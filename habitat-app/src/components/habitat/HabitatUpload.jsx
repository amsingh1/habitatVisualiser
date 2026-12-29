'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { mergeAutoField } from '@/lib/autoLocation';
import { useSession } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import Image from 'next/image';
import { mutate } from 'swr';
import dynamic from 'next/dynamic';
import 'leaflet/dist/leaflet.css';
import exifr from 'exifr'; // Import exifr for EXIF data extraction
import VegUnitCombobox, { findVegUnitByName } from './VegUnitCombobox';
import { draftKey, draftsClosed, saveDraft, loadDraft, deleteDraft } from '@/lib/uploadDraft';
import ConfirmationModal from '@/components/ui/ConfirmationModal';
import SpeciesCombobox, { findSpeciesName, notOnListMessage } from './SpeciesCombobox';
import { MAX_COORDINATE_UNCERTAINTY_M, parseCoordinateUncertainty } from '@/lib/coordinateUncertainty';
import {
  MAX_IMAGES_PER_RECORD,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_MEGAPIXELS,
  FILE_INPUT_ACCEPT,
  formatMegabytes,
  isAllowedImageFile,
  cloudinaryImageUrl,
} from '@/lib/imageUpload';

// Reads an image's pixel size in the browser. Returns null when the browser
// cannot decode the format (e.g. HEIC in most browsers); Cloudinary then
// enforces the megapixel limit itself.
function readImageMegapixels(file) {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new window.Image();
    img.onload = () => {
      const mp = (img.naturalWidth * img.naturalHeight) / 1_000_000;
      URL.revokeObjectURL(objectUrl);
      resolve(mp > 0 ? mp : null);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(null);
    };
    img.src = objectUrl;
  });
}

// Upload error with a kind:
//   'temporary' - network or server hiccup; retried automatically, and the
//                 user can retry again with the button.
//   'rejected'  - Cloudinary refused this file (too large, wrong format...);
//                 retrying will not help, the photo must be removed.
//   'session'   - login expired; the user signs in again, then retries.
class PhotoUploadError extends Error {
  constructor(message, kind) {
    super(message);
    this.kind = kind;
  }
}

// HTTP statuses worth retrying: timeouts, rate limits and server errors.
const isTemporaryStatus = (status) => status === 0 || status === 408 || status === 429 || status >= 500;

// Waits before automatic retry 1 and 2 (milliseconds).
const RETRY_DELAYS_MS = [2000, 5000];

// Uploads one photo straight from the browser to Cloudinary, using a
// signature from our server (the API secret never reaches the browser).
// Resolves with the stored image URL.
// control: { cancelled, xhr } shared with the form, so leaving the page can
// stop the upload in progress.
async function uploadImageToCloudinary(file, onProgress, control) {
  let signResponse;
  try {
    signResponse = await fetch('/api/upload/sign', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ fileName: file.name }),
    });
  } catch {
    throw new PhotoUploadError('No connection to the server.', 'temporary');
  }
  const isJson = (signResponse.headers.get('content-type') || '').includes('application/json');
  const sign = isJson ? await signResponse.json().catch(() => null) : null;
  if (!signResponse.ok || !sign?.signature) {
    if (signResponse.status === 401) {
      throw new PhotoUploadError('Your login has expired.', 'session');
    }
    throw new PhotoUploadError(
      sign?.message || `Could not prepare the upload (server error ${signResponse.status}).`,
      isTemporaryStatus(signResponse.status) ? 'temporary' : 'rejected'
    );
  }

  const formData = new FormData();
  formData.append('file', file);
  formData.append('api_key', sign.apiKey);
  formData.append('timestamp', String(sign.timestamp));
  formData.append('signature', sign.signature);
  formData.append('folder', sign.folder);
  formData.append('public_id', sign.public_id);
  formData.append('allowed_formats', sign.allowed_formats);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    if (control.cancelled) {
      reject(new PhotoUploadError('Upload cancelled.', 'cancelled'));
      return;
    }
    control.xhr = xhr;
    xhr.onabort = () => reject(new PhotoUploadError('Upload cancelled.', 'cancelled'));
    xhr.open('POST', sign.uploadUrl);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    xhr.onload = () => {
      let data = null;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        // Not JSON; handled below.
      }
      if (xhr.status >= 200 && xhr.status < 300 && data?.secure_url) {
        resolve(data.secure_url);
      } else {
        const temporary = isTemporaryStatus(xhr.status);
        reject(new PhotoUploadError(
          data?.error?.message || (temporary
            ? `Cloudinary is not responding (error ${xhr.status}).`
            : `Cloudinary rejected the photo (error ${xhr.status}).`),
          temporary ? 'temporary' : 'rejected'
        ));
      }
    };
    xhr.onerror = () => reject(new PhotoUploadError('Connection lost during upload.', 'temporary'));
    xhr.send(formData);
  });
}

// Uploads one photo, retrying temporary problems automatically
// (RETRY_DELAYS_MS.length extra attempts). onRetry(attemptNumber) is called
// before each retry so the form can say what is happening.
async function uploadImageWithRetry(file, onProgress, onRetry, control) {
  for (let attempt = 0; ; attempt++) {
    if (control.cancelled) throw new PhotoUploadError('Upload cancelled.', 'cancelled');
    try {
      return await uploadImageToCloudinary(file, onProgress, control);
    } catch (err) {
      const kind = err instanceof PhotoUploadError ? err.kind : 'temporary';
      if (kind !== 'temporary' || attempt >= RETRY_DELAYS_MS.length) {
        throw err instanceof PhotoUploadError ? err : new PhotoUploadError(err.message, kind);
      }
      onRetry(attempt + 2);
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
    }
  }
}

const MapSelector = dynamic(
  () => import('./CoordinateMapSelector'),
  { 
    ssr: false,
    loading: () => <div className="text-center p-4">Loading map...</div>
  }
);

const DRAFT_SAVE_DELAY_MS = 1000;
const VEG_RECHECK_MS = 10000;
const VEG_UNCHECKED_ERROR = 'The vegetation names could not be checked yet. Check your internet connection and try again in a moment. What you entered is kept.';

const readAsDataUrl = (file) => new Promise((resolve) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => resolve('');
  reader.readAsDataURL(file);
});

// A separate form per record: without the key, going from "edit" to "upload
// new" in the menu would keep the old record's data in the form.
export default function HabitatUpload() {
  const habitatId = useSearchParams().get('id');
  return <HabitatUploadForm key={habitatId || 'new'} />;
}

function HabitatUploadForm() {
  const { data: session } = useSession();
  const router = useRouter();
  const searchParams = useSearchParams();
  const habitatId = searchParams.get('id'); // Get habitat ID from URL if editing
  const [isEditing, setIsEditing] = useState(!!habitatId);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  // EU vegetation hierarchy: last confirmed valid selections (used to revert invalid text)
  const [lastValidClass, setLastValidClass] = useState('');
  const [lastValidOrder, setLastValidOrder] = useState('');
  const [lastValidAlliance, setLastValidAlliance] = useState('');
  const [exifData, setExifData] = useState(null);
  const [useExifData, setUseExifData] = useState(true);
  const [isLoadingExif, setIsLoadingExif] = useState(false);
  const [isGeocodingLocation, setIsGeocodingLocation] = useState(false);
  
  // Form state
  const [vegClass, setVegClass] = useState('');
  const [vegClassCode, setVegClassCode] = useState(''); // code of the selected class
  const [vegOrder, setVegOrder] = useState('');
  const [vegOrderCode, setVegOrderCode] = useState(''); // code of the selected order, used to filter alliances
  const [vegAlliance, setVegAlliance] = useState('');
  // Alliance that would replace the chosen order/class, waiting for the user's answer
  const [pendingAlliance, setPendingAlliance] = useState(null); // { alliance, orderUnit, classUnit }
  // Names typed while there was no connection, still to be checked: { alliance, order, class }
  const [uncheckedVeg, setUncheckedVeg] = useState({});
  const [vegWarnings, setVegWarnings] = useState({});
  const vegAllianceRef = useRef('');
  const vegOrderRef = useRef('');
  const vegClassRef = useRef('');
  useEffect(() => {
    vegAllianceRef.current = vegAlliance;
    vegOrderRef.current = vegOrder;
    vegClassRef.current = vegClass;
  }, [vegAlliance, vegOrder, vegClass]);
  const [state, setState] = useState('');
  const [country, setCountry] = useState('');
  const [date, setDate] = useState('');
  const [notes, setNotes] = useState('');
  const [dominantSpecies1, setDominantSpecies1] = useState('');
  const [dominantSpecies2, setDominantSpecies2] = useState('');
  const [dominantSpecies3, setDominantSpecies3] = useState('');
  // Species 1 and 2 as saved on the record being edited
  const [savedSpecies, setSavedSpecies] = useState(['', '']);
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [coordinateUncertainty, setCoordinateUncertainty] = useState('');

  // State/Region and Country are filled automatically from the photo GPS, the
  // map or typed coordinates, but only while the user has not typed in them.
  // A user's text (including a site name added after the region) is never
  // replaced; the found location is offered as a suggestion instead.
  const lastAutoStateRef = useRef('');   // value the app filled last
  const lastAutoCountryRef = useRef('');
  const locationRef = useRef({ state: '', country: '' }); // latest field values
  // Coordinates whose location is already known (loaded from the saved record,
  // or looked up by the map), so they are not looked up again.
  const locatedCoordsRef = useRef('');
  const [locationSuggestion, setLocationSuggestion] = useState(null); // { state, country }

  useEffect(() => {
    locationRef.current = { state, country };
  }, [state, country]);

  const applyAutoLocation = useCallback((foundState, foundCountry) => {
    const { state: curState, country: curCountry } = locationRef.current;
    const s = mergeAutoField(curState, lastAutoStateRef.current, foundState);
    // Keep the two fields consistent: if the region is only suggested (the user
    // typed it), suggest the country too instead of changing it on its own.
    const c = s.suggestion
      ? { value: curCountry, lastAuto: lastAutoCountryRef.current,
          suggestion: (foundCountry || '').trim() && (foundCountry || '').trim() !== (curCountry || '').trim()
            ? foundCountry.trim() : '' }
      : mergeAutoField(curCountry, lastAutoCountryRef.current, foundCountry);
    lastAutoStateRef.current = s.lastAuto;
    lastAutoCountryRef.current = c.lastAuto;
    if (s.value !== curState) setState(s.value);
    if (c.value !== curCountry) setCountry(c.value);
    setLocationSuggestion(s.suggestion || c.suggestion
      ? { state: s.suggestion, country: c.suggestion }
      : null);
  }, []);

  // "Use this" on the suggestion: replace the user's text with the found location.
  const applySuggestedLocation = () => {
    if (!locationSuggestion) return;
    if (locationSuggestion.state) {
      setState(locationSuggestion.state);
      lastAutoStateRef.current = locationSuggestion.state;
    }
    if (locationSuggestion.country) {
      setCountry(locationSuggestion.country);
      lastAutoCountryRef.current = locationSuggestion.country;
    }
    setLocationSuggestion(null);
  };
  const [success, setSuccess] = useState('');
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [previews, setPreviews] = useState([]);
  // Cloudinary URL per selected file once uploaded (same index as selectedFiles),
  // so a retry after a failure does not upload the same photo twice.
  const [uploadedUrls, setUploadedUrls] = useState([]);
  // Per selected file: null, or { message, kind } after a failed upload.
  const [uploadErrors, setUploadErrors] = useState([]);
  const [uploadingIndex, setUploadingIndex] = useState(null);
  const [uploadingPercent, setUploadingPercent] = useState(0);
  const [uploadStatus, setUploadStatus] = useState('');
  const [isSaved, setIsSaved] = useState(false);

  const failedCount = uploadErrors.filter(Boolean).length;
  const rejectedCount = uploadErrors.filter((e) => e?.kind === 'rejected').length;
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  // Upload in progress, if any: { cancelled, xhr }. Leaving the page (the
  // component unmounts) stops it, so nothing is saved after the user left.
  const uploadControlRef = useRef(null);
  useEffect(() => () => {
    const control = uploadControlRef.current;
    if (control) {
      control.cancelled = true;
      control.xhr?.abort();
    }
  }, []);
  const [existingImages, setExistingImages] = useState([]);
  const [showMap, setShowMap] = useState(false);
  const fileInputRef = useRef(null);

  // Fetch existing habitat data if editing. Only once per record: the session
  // object is replaced whenever the login is checked again, and loading the
  // record a second time would overwrite what the user has typed.
  const loadedHabitatRef = useRef(null);
  // True once the form shows its starting values (a saved record is loaded)
  const [formReady, setFormReady] = useState(!habitatId);
  const [recordUpdatedAt, setRecordUpdatedAt] = useState(null);
  useEffect(() => {
    const fetchHabitatData = async () => {
      if (!habitatId) return;
      
      try {
        const response = await fetch(`/api/habitats?id=${habitatId}`);
        if (!response.ok) {
          throw new Error('Failed to fetch habitat data');
        }
        
        const data = await response.json();
        const habitat = data.habitat;
        
        // Check if the current user is the owner of this habitat
        if (session && habitat.userEmail !== session.user.email) {
          setError('You do not have permission to edit this vegetation type');
          setTimeout(() => router.push('/habitats'), 2000);
          return;
        }
        
        // Set form values
        const className = habitat.vegClass || habitat.habitatName || '';
        setVegClass(className);
        setLastValidClass(className);
        setVegOrder(habitat.vegOrder || '');
        setLastValidOrder(habitat.vegOrder || '');
        setVegAlliance(habitat.vegAlliance || '');
        setLastValidAlliance(habitat.vegAlliance || '');
        setState(habitat.state || '');
        setCountry(habitat.country || '');
        setDate(habitat.date ? new Date(habitat.date).toISOString().split('T')[0] : '');
        setNotes(habitat.notes || '');
        setDominantSpecies1(habitat.dominantSpecies1 || '');
        setDominantSpecies2(habitat.dominantSpecies2 || '');
        setDominantSpecies3(habitat.dominantSpecies3 || '');
        setSavedSpecies([habitat.dominantSpecies1 || '', habitat.dominantSpecies2 || '']);

        // Resolve class/order codes so dropdowns work correctly in edit mode
        const resolveCode = async (name, type) => {
          try {
            const r = await fetch(`/api/eu-veg-units/search?type=${type}&name=${encodeURIComponent(name)}`);
            if (!r.ok) return null;
            const d = await r.json();
            return d.units?.[0] || null;
          } catch { return null; }
        };

        const orderName = habitat.vegOrder || '';

        // Resolve class code
        const classMatch = className ? await resolveCode(className, 'class') : null;
        if (classMatch) {
          setVegClassCode(classMatch.code);
        }

        // Resolve order code
        if (orderName) {
          const orderMatch = await resolveCode(orderName, 'order');
          if (orderMatch) setVegOrderCode(orderMatch.code);
        }

        // Parse GPS coordinate if it exists
        if (habitat.gpsCoordinate) {
          const coords = habitat.gpsCoordinate.split(',');
          if (coords.length === 2) {
            // Keep the saved State/Region and Country: do not look these up again.
            locatedCoordsRef.current = `${parseFloat(coords[0])},${parseFloat(coords[1])}`;
            setLatitude(coords[0].trim());
            setLongitude(coords[1].trim());
          }
        }
        
        setCoordinateUncertainty(
          habitat.coordinateUncertaintyMeters != null ? String(habitat.coordinateUncertaintyMeters) : ''
        );

        // Set existing images
        if (habitat.imageUrl && habitat.imageUrl.length > 0) {
          setExistingImages(habitat.imageUrl);
        }
        setRecordUpdatedAt(habitat.updatedAt ? new Date(habitat.updatedAt).getTime() : null);
        setFormReady(true);
      } catch (error) {
        console.error('Error fetching habitat data:', error);
        loadedHabitatRef.current = null; // not loaded: allow another try
        setError('Failed to load vegetation type data. Please try again.');
      }
    };
    
    if (habitatId && session && loadedHabitatRef.current !== habitatId) {
      loadedHabitatRef.current = habitatId;
      fetchHabitatData();
    }
  }, [habitatId, session, router]);
  // Photos restored from a draft: their date and GPS were already used, and
  // reading them again would replace what the user corrected.
  const skipExifForRef = useRef(null);
   // Extract EXIF data when selectedFiles array changes or useExifData toggle changes
  useEffect(() => {
    // Create a flag to track if we should process EXIF data
    // This helps prevent unnecessary processing
    const shouldProcessExif = useExifData && selectedFiles.length > 0;
    
    if (skipExifForRef.current && skipExifForRef.current === selectedFiles) return;

    const extractExifData = async () => {
      // Handle clearing fields when useExifData is toggled off
        if (!useExifData) {
        // If we're not using EXIF data, clear the fields that might have been populated by EXIF
        if (exifData) {
          // Clear coordinates if they were set from EXIF data
          if (exifData.latitude && exifData.longitude) {
            setLatitude('');
            setLongitude('');
          }
          
          // Clear date if it was set from EXIF data
          if (exifData.DateTimeOriginal) {
            setDate('');
          }
        }
        return;
      }      // Only proceed if there are files and shouldProcessExif flag is true
      if (!shouldProcessExif) return;
      
      // Show the loading indicator
      setIsLoadingExif(true);
      
      try {
        let foundUsefulExif = false;
        let extractedData = null;
        
        // Try each file until we find one with the data we need
        for (const file of selectedFiles) {
          // Extract GPS and DateTime information
          const data = await exifr.parse(file, {
            gps: true,
            exif: true,
          });
          
          if (data) {
            // Check if this file has the important EXIF data we need
            const hasCoordinates = data.latitude && data.longitude;
            const hasDate = data.DateTimeOriginal;
            
            // If this file has coordinates or date, use it
            if (hasCoordinates || hasDate) {
              extractedData = data;
              foundUsefulExif = true;
              console.log('Found image with useful EXIF data:', data);
              break; // Stop searching once we find a good one
            } else {
              console.log('Image has EXIF data but missing important fields');
            }
          }
        }
        
        // If we found useful EXIF data, update the UI
        if (foundUsefulExif && extractedData) {
          // Populate GPS coordinates if available
          if (extractedData.latitude && extractedData.longitude) {
            setLatitude(extractedData.latitude.toFixed(6));
            setLongitude(extractedData.longitude.toFixed(6));
          }
            
          // Populate date if available
          if (extractedData.DateTimeOriginal) {
            try {
              const exifDate = new Date(extractedData.DateTimeOriginal);
              // Make sure the date is valid before using it
              if (!isNaN(exifDate.getTime())) {
                setDate(exifDate.toISOString().split('T')[0]);
              } else {
                console.warn('Could not parse EXIF date:', extractedData.DateTimeOriginal);
              }
            } catch (err) {
              console.error('Error parsing EXIF date:', err);
            }
          }
          
          // Set the EXIF data after handling the form fields
          // to prevent triggering the useEffect again
          setExifData(extractedData);
        } else {
          console.log('No images with useful EXIF data found');
        }
      } catch (error) {
        console.error('Error extracting EXIF data:', error);
        // Don't set error state to avoid UI disruption
      } finally {
        // Hide the loading indicator
        setIsLoadingExif(false);
      }
    };
    
    extractExifData();
  }, [selectedFiles, useExifData]); // Removed exifData from dependencies

  // Fetch a single unit by its exact code — used to auto-fill parent fields.
  const lookupUnitByCode = async (code) => {
    try {
      const r = await fetch(`/api/eu-veg-units/search?code=${encodeURIComponent(code)}`);
      if (!r.ok) return null;
      const d = await r.json();
      return d.units?.[0] || null;
    } catch { return null; }
  };

  // Reverse geocode coordinates to get location info
  useEffect(() => {
    const reverseGeocode = async () => {
      // Only proceed if we have valid coordinates
      const lat = parseFloat(latitude);
      const lng = parseFloat(longitude);
      
      if (!latitude || !longitude || isNaN(lat) || isNaN(lng)) {
        setLocationSuggestion(null);
        return;
      }
      
      // Validate coordinate ranges
      if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        return;
      }

      // Location already known for these coordinates (saved record, or the
      // map looked it up): do not look it up again.
      const coordsKey = `${lat},${lng}`;
      if (locatedCoordsRef.current === coordsKey) {
        return;
      }
      
      setIsGeocodingLocation(true);
      
      try {
        // Use OpenStreetMap Nominatim for reverse geocoding (free, no API key needed)
        const response = await fetch(
          `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=10&addressdetails=1&accept-language=en`,
          {
            headers: {
              'Accept': 'application/json',
              'User-Agent': 'HabitatVisualiser/1.0' // Nominatim requires a User-Agent
            }
          }
        );
        
        if (!response.ok) {
          throw new Error('Geocoding failed');
        }
        
        const data = await response.json();
        
        // Extract state and country from the response
        if (data.address) {
          // Get state/region (try different field names as they vary by country)
          const stateValue = data.address.state || 
                           data.address.region || 
                           data.address.province || 
                           data.address.county ||
                           '';
          
          // Get country
          const countryValue = data.address.country || '';
          
          // Fill State/Region and Country unless the user has typed in them
          // (then the found location is offered as a suggestion)
          if (stateValue || countryValue) {
            locatedCoordsRef.current = coordsKey;
            applyAutoLocation(stateValue, countryValue);
          }
        }
      } catch (error) {
        console.error('Error reverse geocoding:', error);
        // Fail silently - don't disrupt the user experience
      } finally {
        setIsGeocodingLocation(false);
      }
    };
    
    // Debounce the geocoding to avoid too many API calls
    const debounceTimer = setTimeout(reverseGeocode, 800);
    return () => clearTimeout(debounceTimer);
  }, [latitude, longitude, applyAutoLocation]); // Only depend on coordinates, not state/country to avoid loops
  // Checks picked/dropped files against the upload limits (type, size,
  // megapixels, photos per record) and adds the ones that pass.
  const addFiles = async (incoming) => {
    if (incoming.length === 0 || isUploading || isSaved) return;

    const problems = [];
    const accepted = [];
    let slotsLeft = MAX_IMAGES_PER_RECORD - existingImages.length - selectedFiles.length;

    for (const file of incoming) {
      if (!isAllowedImageFile(file)) {
        problems.push(`${file.name} is not a supported image type (JPG, PNG, HEIC, WebP).`);
        continue;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        problems.push(`${file.name} is ${formatMegabytes(file.size)}, the maximum is ${formatMegabytes(MAX_IMAGE_BYTES)}.`);
        continue;
      }
      const megapixels = await readImageMegapixels(file);
      if (megapixels !== null && megapixels > MAX_IMAGE_MEGAPIXELS) {
        problems.push(`${file.name} is ${Math.round(megapixels)} MP, the maximum is ${MAX_IMAGE_MEGAPIXELS} MP.`);
        continue;
      }
      if (slotsLeft <= 0) {
        problems.push(`${file.name} was not added: a record can have at most ${MAX_IMAGES_PER_RECORD} photos.`);
        continue;
      }
      slotsLeft -= 1;
      accepted.push(file);
    }

    setError(problems.join(' '));
    if (accepted.length === 0) return;

    // Clear existing EXIF data if we have any to allow the useEffect to find new EXIF data
    if (exifData) {
      setExifData(null);
    }

    // Generate previews for the accepted files
    const previewPromises = accepted.map((file) => {
      const reader = new FileReader();
      return new Promise((resolve) => {
        reader.onload = () => resolve(reader.result);
        reader.readAsDataURL(file);
      });
    });

    // Update state only once to minimize renders
    Promise.all(previewPromises).then((previewUrls) => {
      setSelectedFiles(prevFiles => [...prevFiles, ...accepted]);
      setPreviews(prevPreviews => [...prevPreviews, ...previewUrls]);
      setUploadedUrls(prev => [...prev, ...accepted.map(() => null)]);
      setUploadErrors(prev => [...prev, ...accepted.map(() => null)]);
    });
  };

  const handleFileChange = async (e) => {
    const files = Array.from(e.target.files);
    // Reset so picking the same file again (e.g. after removing it) triggers onChange
    e.target.value = '';
    await addFiles(files);
  };


  const handleDragEnter = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) {
      setIsDragging(true);
    }
  };  const handleDrop = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    
    const files = Array.from(e.dataTransfer.files);
    await addFiles(files);
    
    // EXIF data extraction is now handled by the useEffect hook that watches selectedFiles
  };

  const triggerFileInput = () => {
    if (isUploading || isSaved) return;
    fileInputRef.current.click();
  };

  // Picking a different class clears the order and alliance below it; re-picking the same one keeps them.
  const selectClassSuggestion = (nameWithoutAuthority, code) => {
    const changed = vegClassCode ? code !== vegClassCode : nameWithoutAuthority !== lastValidClass;
    setVegClass(nameWithoutAuthority);
    setLastValidClass(nameWithoutAuthority);
    setVegClassCode(code);
    setUncheckedVeg({});
    setVegWarnings({});
    if (changed) {
      setVegOrder('');
      setLastValidOrder('');
      setVegOrderCode('');
      setVegAlliance('');
      setLastValidAlliance('');
    }
  };

  // Selecting an order: store its code, auto-fill the class, and clear the alliance if the order changed.
  const selectOrderSuggestion = async (nameWithoutAuthority, code) => {
    const changed = vegOrderCode ? code !== vegOrderCode : nameWithoutAuthority !== lastValidOrder;
    setVegOrder(nameWithoutAuthority);
    setLastValidOrder(nameWithoutAuthority);
    setVegOrderCode(code);
    setUncheckedVeg({});
    setVegWarnings({});
    if (changed) {
      setVegAlliance('');
      setLastValidAlliance('');
    }

    // Auto-fill class — class code is the first 2 chars of the order code
    const derivedClassCode = code.slice(0, 2);
    if (vegClassCode !== derivedClassCode) {
      const classUnit = await lookupUnitByCode(derivedClassCode);
      if (classUnit) {
        setVegClass(classUnit.name_without_authority);
        setLastValidClass(classUnit.name_without_authority);
        setVegClassCode(classUnit.code);
      }
    }
  };

  const applyAlliance = ({ alliance, orderUnit, classUnit }) => {
    setUncheckedVeg({});
    setVegWarnings({});
    setVegAlliance(alliance.name_without_authority);
    setLastValidAlliance(alliance.name_without_authority);
    if (orderUnit) {
      setVegOrder(orderUnit.name_without_authority);
      setLastValidOrder(orderUnit.name_without_authority);
      setVegOrderCode(orderUnit.code);
    }
    if (classUnit) {
      setVegClass(classUnit.name_without_authority);
      setLastValidClass(classUnit.name_without_authority);
      setVegClassCode(classUnit.code);
    }
  };

  // Selecting an alliance: auto-fill order and class from the alliance code.
  // If that would replace an order or class already chosen, ask first.
  const selectAllianceSuggestion = async (alliance) => {
    // Alliance code structure: AB12C -> order = AB12, class = AB
    const orderCode = alliance.code.slice(0, 4);
    const classCode = alliance.code.slice(0, 2);
    const replaces = Boolean(
      (lastValidOrder && vegOrderCode !== orderCode) || (lastValidClass && vegClassCode !== classCode)
    );
    // Until the user agrees, the field keeps the alliance chosen before
    setVegAlliance(replaces ? lastValidAlliance : alliance.name_without_authority);
    if (!replaces) setLastValidAlliance(alliance.name_without_authority);

    const [orderUnit, classUnit] = await Promise.all([
      lookupUnitByCode(orderCode),
      lookupUnitByCode(classCode),
    ]);
    if (!replaces) {
      applyAlliance({ alliance, orderUnit, classUnit });
    } else if (orderUnit && classUnit) {
      setPendingAlliance({ alliance, orderUnit, classUnit });
    } else {
      setError('The order and class of this alliance could not be loaded, so nothing was changed. Check your internet connection and choose the alliance again.');
    }
  };

  const cancelPendingAlliance = useCallback(() => setPendingAlliance(null), []);

  // The user edits a vegetation field: an earlier "to check" or warning no longer applies
  const editVeg = (level, setText) => (text) => {
    setText(text);
    setUncheckedVeg(({ [level]: _old, ...rest }) => rest);
    setVegWarnings(({ [level]: _old, ...rest }) => rest);
  };
  const keepUnchecked = (level) => (text) => setUncheckedVeg((prev) => ({ ...prev, [level]: text }));

  // Check names typed without a connection, the lowest level first: choosing
  // an alliance also fills in its order and class.
  // One name at a time: a class checked while the alliance is still filling in
  // its own class would clear that alliance.
  const recheckVegRef = useRef(null);
  const recheckBusyRef = useRef(false);
  useEffect(() => {
    const checkNext = async () => {
      const level = ['alliance', 'order', 'class'].find((l) => uncheckedVeg[l]);
      if (!level || pendingAlliance) return;
      const text = uncheckedVeg[level];
      let unit;
      try {
        unit = await findVegUnitByName(level, text);
      } catch {
        return; // still no connection
      }
      const current = { alliance: vegAllianceRef, order: vegOrderRef, class: vegClassRef }[level].current;
      if (current.trim() !== text) return; // edited in the meantime
      if (!unit) {
        setVegWarnings((prev) => ({ ...prev, [level]: `"${text}" is not on the list. Please choose a name from the list.` }));
      } else if (level === 'alliance') {
        await selectAllianceSuggestion(unit);
      } else if (level === 'order') {
        await selectOrderSuggestion(unit.name_without_authority, unit.code);
      } else {
        selectClassSuggestion(unit.name_without_authority, unit.code);
      }
      setUncheckedVeg(({ [level]: _old, ...rest }) => rest);
      setError((prev) => (prev === VEG_UNCHECKED_ERROR ? '' : prev));
    };
    recheckVegRef.current = async () => {
      if (recheckBusyRef.current) return;
      recheckBusyRef.current = true;
      try {
        await checkNext();
      } finally {
        recheckBusyRef.current = false;
      }
    };
  });
  const hasUncheckedVeg = Object.keys(uncheckedVeg).length > 0;
  useEffect(() => {
    if (!hasUncheckedVeg) return undefined;
    const recheck = () => recheckVegRef.current();
    const soon = setTimeout(recheck, 500);
    const timer = setInterval(recheck, VEG_RECHECK_MS);
    window.addEventListener('online', recheck);
    return () => {
      clearTimeout(soon);
      clearInterval(timer);
      window.removeEventListener('online', recheck);
    };
  }, [hasUncheckedVeg, uncheckedVeg]);

  // ---- Draft: the unsaved form, kept in this browser (lib/uploadDraft.js) ----
  const userId = session?.user?.id || session?.user?.email || '';
  const myDraftKey = userId ? draftKey(userId, habitatId) : '';
  const [offeredDraft, setOfferedDraft] = useState(null); // found, waiting for Restore or Discard
  const [checkedDraftKey, setCheckedDraftKey] = useState(''); // key already looked up
  const [draftStatus, setDraftStatus] = useState(null); // { savedAt, photosNotKept } or { failed: true }

  // What the user entered, to see whether anything changed
  const content = JSON.stringify([
    vegAlliance, vegOrder, vegClass, state, country, date, notes, dominantSpecies1, dominantSpecies2,
    dominantSpecies3, latitude, longitude, coordinateUncertainty, existingImages,
  ]);
  const [startContent, setStartContent] = useState(null);
  if (formReady && startContent === null) setStartContent(content);
  const hasUnsavedChanges = !isSaved && startContent !== null
    && (content !== startContent || selectedFiles.length > 0);

  useEffect(() => {
    if (!myDraftKey || !formReady || checkedDraftKey === myDraftKey) return undefined;
    let ignore = false;
    loadDraft(myDraftKey)
      .catch((err) => { console.error('Draft could not be read:', err); return null; })
      .then((draft) => {
        if (ignore) return;
        setOfferedDraft(draft);
        setCheckedDraftKey(myDraftKey);
      });
    return () => { ignore = true; };
  }, [myDraftKey, formReady, checkedDraftKey]);

  // Save about a second after the last change; at once when the page is hidden or left
  const pendingSaveRef = useRef(null);
  const hasDraftRef = useRef(false);
  const mayStoreDraft = Boolean(myDraftKey) && checkedDraftKey === myDraftKey && !offeredDraft && !isSaved;
  useEffect(() => {
    if (!mayStoreDraft) return undefined;
    if (!hasUnsavedChanges) {
      // Everything was undone: nothing left to restore
      if (hasDraftRef.current) {
        hasDraftRef.current = false;
        deleteDraft(myDraftKey).then(() => setDraftStatus(null), () => {});
      }
      return undefined;
    }
    const save = () => {
      pendingSaveRef.current = null;
      hasDraftRef.current = true;
      const fields = {
        vegAlliance, vegOrder, vegClass, lastValidAlliance, lastValidOrder, lastValidClass, vegOrderCode, vegClassCode,
        state, country, date, notes, dominantSpecies1, dominantSpecies2, dominantSpecies3,
        latitude, longitude, coordinateUncertainty, useExifData, existingImages,
        lastAutoState: lastAutoStateRef.current, lastAutoCountry: lastAutoCountryRef.current,
      };
      saveDraft(myDraftKey, userId, fields, selectedFiles.map((file, i) => ({ file, url: uploadedUrls[i] })))
        .then((result) => { if (result) setDraftStatus(result); })
        .catch((err) => {
          console.error('Draft could not be stored:', err);
          setDraftStatus({ failed: true });
        });
    };
    pendingSaveRef.current = save;
    const timer = setTimeout(save, DRAFT_SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [mayStoreDraft, hasUnsavedChanges, myDraftKey, userId, vegAlliance, vegOrder, vegClass, lastValidAlliance,
    lastValidOrder, lastValidClass, vegOrderCode, vegClassCode, state, country, date, notes, dominantSpecies1,
    dominantSpecies2, dominantSpecies3, latitude, longitude, coordinateUncertainty, useExifData, existingImages,
    selectedFiles, uploadedUrls]);

  useEffect(() => {
    const saveNow = () => pendingSaveRef.current?.();
    const onVisibility = () => { if (document.visibilityState === 'hidden') saveNow(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', saveNow);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', saveNow);
      saveNow();
    };
  }, []);

  const removeDraft = () => {
    pendingSaveRef.current = null;
    hasDraftRef.current = false;
    if (myDraftKey) deleteDraft(myDraftKey).catch((err) => console.error('Draft could not be deleted:', err));
  };

  const discardDraft = () => {
    removeDraft();
    setOfferedDraft(null);
  };

  const restoreDraft = async () => {
    const { fields: f, photos, missingPhotos } = offeredDraft;
    const files = photos.map((p) => p.file);
    const previewUrls = await Promise.all(files.map(readAsDataUrl));

    setVegAlliance(f.vegAlliance);
    setVegOrder(f.vegOrder);
    setVegClass(f.vegClass);
    setLastValidAlliance(f.lastValidAlliance);
    setLastValidOrder(f.lastValidOrder);
    setLastValidClass(f.lastValidClass);
    setVegOrderCode(f.vegOrderCode);
    setVegClassCode(f.vegClassCode);
    // Names not checked before the page was closed are checked now
    setUncheckedVeg(Object.fromEntries([
      ['alliance', f.vegAlliance, f.lastValidAlliance],
      ['order', f.vegOrder, f.lastValidOrder],
      ['class', f.vegClass, f.lastValidClass],
    ].filter(([, text, valid]) => text.trim() && text.trim() !== valid.trim()).map(([level, text]) => [level, text.trim()])));
    setVegWarnings({});
    // Keep the restored place; look it up only if it was never found (no connection)
    if (f.state || f.country) {
      locatedCoordsRef.current = `${parseFloat(f.latitude)},${parseFloat(f.longitude)}`;
    }
    lastAutoStateRef.current = f.lastAutoState;
    lastAutoCountryRef.current = f.lastAutoCountry;
    setState(f.state);
    setCountry(f.country);
    setDate(f.date);
    setNotes(f.notes);
    setDominantSpecies1(f.dominantSpecies1);
    setDominantSpecies2(f.dominantSpecies2);
    setDominantSpecies3(f.dominantSpecies3);
    setLatitude(f.latitude);
    setLongitude(f.longitude);
    setCoordinateUncertainty(f.coordinateUncertainty);
    // Photos removed in the draft stay removed; ones deleted elsewhere do not come back
    setExistingImages((current) => current.filter((url) => f.existingImages.includes(url)));

    skipExifForRef.current = files;
    setUseExifData(f.useExifData);
    setExifData(null);
    setSelectedFiles(files);
    setPreviews(previewUrls);
    setUploadedUrls(photos.map((p) => p.url));
    setUploadErrors(files.map(() => null));
    setError(missingPhotos > 0
      ? `${plural(missingPhotos, 'photo')} could not be restored. Please add ${missingPhotos === 1 ? 'it' : 'them'} again.`
      : '');
    hasDraftRef.current = true;
    setOfferedDraft(null);
  };

  // Warn before closing or reloading the tab with unsaved changes or a running upload.
  const warnOnLeave = isUploading || hasUnsavedChanges;
  useEffect(() => {
    if (!warnOnLeave) return undefined;
    const warn = (event) => {
      if (draftsClosed()) return; // signing out, already asked
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [warnOnLeave]);

  const confirmLeaving = useCallback(() => window.confirm(isUploading
    ? 'Photos are still uploading. If you leave this page, the upload stops and this record is not saved. Leave this page?'
    : 'This record is not saved yet. Leave this page? You can continue it later in this browser: open this form again and choose "Restore".'),
  [isUploading]);

  // Ask before following a link inside the app (top menu, footer...). Runs in
  // the capture phase so it sees the click before Next.js <Link> navigates.
  useEffect(() => {
    if (!warnOnLeave) return undefined;
    const confirmLeave = (event) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target.closest?.('a[href]');
      if (!link || (link.target && link.target !== '_self')) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin === window.location.origin && url.pathname === window.location.pathname && url.search === window.location.search) return;
      if (!confirmLeaving()) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    document.addEventListener('click', confirmLeave, true);
    return () => document.removeEventListener('click', confirmLeave, true);
  }, [warnOnLeave, confirmLeaving]);

  // Erasing a field is allowed unless something below it is still selected; then the old value returns.
  const handleClassEmpty = () => {
    if (vegOrder || vegAlliance) {
      setVegClass(lastValidClass);
      return;
    }
    setVegClass('');
    setLastValidClass('');
    setVegClassCode('');
  };

  const handleOrderEmpty = () => {
    if (vegAlliance) {
      setVegOrder(lastValidOrder);
      return;
    }
    setVegOrder('');
    setLastValidOrder('');
    setVegOrderCode('');
  };

  const handleAllianceEmpty = () => {
    setVegAlliance('');
    setLastValidAlliance('');
  };

  const removeImage = (index) => {
    const updatedFiles = [...selectedFiles];
    const updatedPreviews = [...previews];
    const updatedUploadedUrls = [...uploadedUrls];
    const updatedUploadErrors = [...uploadErrors];
    
    updatedFiles.splice(index, 1);
    updatedPreviews.splice(index, 1);
    updatedUploadedUrls.splice(index, 1);
    updatedUploadErrors.splice(index, 1);
  
    // If no images remain, clear the EXIF data and form fields
    if (updatedFiles.length === 0) {
      // If useExifData is true and we have EXIF data, clear the coordinates and date fields
      if (useExifData && exifData) {
        if (exifData.latitude && exifData.longitude) {
          setLatitude('');
          setLongitude('');
        }
        if (exifData.DateTimeOriginal) {
          setDate('');
        }
      }
      // Clear EXIF data last to avoid triggering unnecessary re-renders
      setExifData(null);
    } else if (exifData) {
      // If EXIF data exists and we still have files, clear it to allow a rescan
      // The useEffect will automatically run again due to selectedFiles changing
      setExifData(null);
    }
    
    // Always update the files/previews state last to ensure only one re-render
    setSelectedFiles(updatedFiles);
    setPreviews(updatedPreviews);
    setUploadedUrls(updatedUploadedUrls);
    setUploadErrors(updatedUploadErrors);
    if (updatedUploadErrors.every((e) => !e)) setError('');
  };

  const removeExistingImage = (index) => {
    const updatedImages = [...existingImages];
    updatedImages.splice(index, 1);
    setExistingImages(updatedImages);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    
    if (!session) {
      setError('You must be signed in to upload or edit');
      return;
    }
    
    // Validation for new uploads
    if (!isEditing && (!selectedFiles || selectedFiles.length === 0)) {
      setError('Please select at least one image to upload');
      return;
    }
    
    // Validation for edits - must have at least one image (either existing or new)
    if (isEditing && existingImages.length === 0 && (!selectedFiles || selectedFiles.length === 0)) {
      setError('Your vegetation type must have at least one image');
      return;
    }

    if (rejectedCount > 0) {
      setError(`Remove the ${plural(rejectedCount, 'photo')} marked "Rejected" (✕ button on the photo) before saving.`);
      return;
    }

    if (selectedFiles.length > 0 && existingImages.length + selectedFiles.length > MAX_IMAGES_PER_RECORD) {
      setError(`A record can have at most ${MAX_IMAGES_PER_RECORD} photos. Please remove some.`);
      return;
    }
    
    // Text typed but not chosen (e.g. saved with Enter), or a change not yet confirmed
    if (hasUncheckedVeg) {
      setError(VEG_UNCHECKED_ERROR);
      return;
    }
    const unfinished = [
      ['alliance', vegAlliance, lastValidAlliance],
      ['order', vegOrder, lastValidOrder],
      ['class', vegClass, lastValidClass],
    ].find(([, text, valid]) => text.trim() !== valid.trim());
    if (unfinished || pendingAlliance) {
      setError(`Please finish choosing the vegetation ${unfinished ? unfinished[0] : 'alliance'}: pick it from the list, or clear the field.`);
      return;
    }

    if (!vegClass || !state || !country) {
      setError('Vegetation class, state, and country are required');
      return;
    }
    
    if (!latitude || !longitude) {
      setError('Both latitude and longitude are required');
      return;
    }
    
    // Validate latitude and longitude are numbers
    const lat = parseFloat(latitude);
    const lng = parseFloat(longitude);
    if (isNaN(lat) || isNaN(lng)) {
      setError('Latitude and longitude must be valid numbers');
      return;
    }
    
    if (lat < -90 || lat > 90) {
      setError('Latitude must be between -90 and 90');
      return;
    }
    
    if (lng < -180 || lng > 180) {
      setError('Longitude must be between -180 and 180');
      return;
    }

    const uncertaintyCheck = parseCoordinateUncertainty(coordinateUncertainty);
    if (uncertaintyCheck.error) {
      setError(uncertaintyCheck.error);
      return;
    }
    
    setIsUploading(true);
    setUploadProgress(0);
    setError('');

    const control = { cancelled: false, xhr: null };
    uploadControlRef.current = control;

    try {
      // Species 1 and 2 must be on the species list (checked before any photo
      // is sent). A name already saved on the record may stay as it is.
      const checkedSpecies = [dominantSpecies1.trim(), dominantSpecies2.trim()];
      for (let i = 0; i < checkedSpecies.length; i++) {
        const text = checkedSpecies[i];
        if (!text || text === savedSpecies[i].trim()) continue;
        let name;
        try {
          name = await findSpeciesName(text);
        } catch {
          throw new Error('The species names could not be checked. Check your internet connection and that you are still signed in, then try again.');
        }
        if (!name) throw new Error(`Dominant species ${i + 1}: ${notOnListMessage(text)}`);
        checkedSpecies[i] = name;
      }
      if (control.cancelled) return;

      // Upload new photos straight to Cloudinary, one at a time. Photos that
      // already uploaded (in an earlier attempt) are not sent again. A failed
      // photo does not stop the others; failures are reported at the end.
      const newImageUrls = [...uploadedUrls];
      const newErrors = selectedFiles.map((_, i) => uploadErrors[i] || null);
      const total = selectedFiles.length;
      let sessionExpired = false;
      for (let i = 0; i < total; i++) {
        if (newImageUrls[i]) continue;
        const file = selectedFiles[i];
        newErrors[i] = null;
        setUploadErrors([...newErrors]);
        setUploadingIndex(i);
        setUploadingPercent(0);
        setUploadStatus(`Uploading photo ${i + 1} of ${total}…`);
        try {
          newImageUrls[i] = await uploadImageWithRetry(
            file,
            (fraction) => {
              setUploadingPercent(Math.round(fraction * 100));
              setUploadProgress(Math.round(((i + fraction) / total) * 90));
            },
            (attempt) => {
              setUploadingPercent(0);
              setUploadStatus(
                `Uploading photo ${i + 1} of ${total}… connection problem, trying again (attempt ${attempt} of ${RETRY_DELAYS_MS.length + 1})`
              );
            },
            control
          );
          setUploadedUrls([...newImageUrls]);
        } catch (uploadError) {
          // User left the page: stop quietly, do not save.
          if (uploadError.kind === 'cancelled' || control.cancelled) return;
          newErrors[i] = { message: uploadError.message, kind: uploadError.kind || 'temporary' };
          setUploadErrors([...newErrors]);
          if (uploadError.kind === 'session') {
            sessionExpired = true;
            break;
          }
        }
        setUploadProgress(Math.round(((i + 1) / total) * 90));
      }
      setUploadingIndex(null);

      const failures = newErrors.filter(Boolean);
      if (sessionExpired) {
        throw new Error(
          'Your login has expired. Sign in again in a new browser tab, then come back and press the button to continue. ' +
          'Photos already uploaded are kept.'
        );
      }
      if (failures.length > 0) {
        const rejected = failures.filter((f) => f.kind === 'rejected').length;
        const temporary = failures.length - rejected;
        let message =
          `${failures.length} of ${total} photos could not be uploaded (marked in red on the photos). ` +
          'The record is not saved yet; the other photos are uploaded and kept.';
        if (rejected > 0) {
          message += ` ${plural(rejected, 'photo')} marked "Rejected" cannot be uploaded: remove ${rejected === 1 ? 'it' : 'them'} with the ✕ button.`;
        }
        if (temporary > 0) {
          message += ` For the ${temporary === 1 ? 'photo' : 'photos'} marked "Failed", check your internet connection and press "Retry".`;
        }
        throw new Error(message);
      }
      if (control.cancelled) return;
      setUploadStatus('Saving record…');

      const updatedImageUrls = [...existingImages, ...newImageUrls];
      
      setUploadProgress(90);
      
      // Prepare data for API call
      const habitatData = {
        gpsCoordinate: `${latitude},${longitude}`,
        // null = no value (clears it when editing)
        coordinateUncertaintyMeters: parseCoordinateUncertainty(coordinateUncertainty).value,
        vegClass,
        vegOrder,
        vegAlliance,
        state,
        country,
        date: date || new Date().toISOString(),
        notes,
        dominantSpecies1: checkedSpecies[0],
        dominantSpecies2: checkedSpecies[1],
        dominantSpecies3,
        imageUrl: updatedImageUrls,
      };
      
      // If editing, add the habitat ID
      if (isEditing) {
        habitatData.habitatId = habitatId;
      }
      
      // Create or update habitat entry
      const response = await fetch('/api/habitats', {
        method: isEditing ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify(habitatData),
      });
      
      setUploadProgress(95);
      
      // Get response
      const responseText = await response.text();
      const data = responseText ? JSON.parse(responseText) : {};
      
      if (!response.ok) {
        const reason = data.message || `server error ${response.status}`;
        throw new Error(
          selectedFiles.length > 0
            ? `Saving the record failed: ${reason}. Your photos are uploaded and kept; press the button to try saving again.`
            : `Saving the record failed: ${reason}.`
        );
      }
      
      // Saved on the server: the draft is no longer needed (also if the user left meanwhile)
      removeDraft();

      setUploadProgress(100);
      
      // Invalidate SWR cache to refresh habitat list
      mutate('/api/habitats');
      
      // Keep the filled form visible (read-only) with the confirmation for a
      // moment, then open the list. It used to clear the form first, which
      // showed an empty form for 2 seconds before leaving.
      // The user may have left while the record was being saved; then do not
      // pull them back to the list.
      if (control.cancelled) return;
      setIsSaved(true);
      setSuccess(isEditing ? 'Vegetation record updated successfully!' : 'Vegetation record uploaded successfully!');
      setTimeout(() => {
        if (!control.cancelled) router.push('/habitats');
      }, 1000);
      
    } catch (error) {
      console.error('Error:', error);
      setError(error.message || 'An unexpected error occurred');
    } finally {
      setIsUploading(false);
      setUploadingIndex(null);
      setUploadProgress(0);
      setUploadStatus('');
    }
  };

  const submitLabel = isSaved
    ? 'Saved ✓ Opening the list…'
    : isUploading
      ? (uploadingIndex !== null ? 'Uploading photos…' : 'Saving...')
      : rejectedCount > 0
        ? `Remove ${plural(rejectedCount, 'rejected photo')} to continue`
        : failedCount > 0
          ? `Retry ${plural(failedCount, 'failed photo')} and save`
          : isEditing ? 'Update vegetation record' : 'Upload vegetation record';

  return (
    <div className="bg-white shadow rounded-lg p-6 mb-6">
      <h2 className="text-2xl font-bold mb-4">{isEditing ? 'Edit vegetation record' : 'Upload new vegetation record'}</h2>
      
      {error && (
        <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded mb-4">
          {error}
        </div>
      )}
      
      {success && (
        <div className="bg-green-100 border border-green-400 text-green-700 px-4 py-3 rounded mb-4">
          {success}
        </div>
      )}
      
      <form onSubmit={handleSubmit}>
        <div className="mb-4">
          <div 
            onClick={triggerFileInput}
            onDragEnter={handleDragEnter}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`border-2 border-dashed ${isDragging ? 'border-emerald-600 bg-emerald-50' : 'border-gray-300'} rounded-lg p-4 text-center cursor-pointer hover:bg-gray-50 transition-colors duration-200 relative`}
          >
            {/* Show existing images if editing */}
            {isEditing && existingImages && existingImages.length > 0 && (
              <>
                <h3 className="text-sm font-medium text-gray-700 mb-2">Current images:</h3>
                <div className="grid grid-cols-3 gap-4 mb-4">
                  {existingImages.map((imageUrl, index) => (
                    <div key={`existing-${index}`} className="relative h-64 inline-block">
                      <Image
                        src={cloudinaryImageUrl(imageUrl, 'thumb')}
                        alt={`Existing Image ${index + 1}`}
                        fill
                        unoptimized
                        className="object-contain"
                      />
                      {!isUploading && !isSaved && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeExistingImage(index);
                          }}
                          className="absolute top-2 right-2 bg-red-500 text-white rounded-full p-1 hover:bg-red-600"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}
            
            {/* Show new file previews */}
            {previews && previews.length > 0 && (
              <>
                {isEditing && <h3 className="text-sm font-medium text-gray-700 mb-2">New images to add:</h3>}
                <div className="grid grid-cols-3 gap-4">
                  {previews.map((preview, index) => {
                    const photoError = uploadErrors[index];
                    const isPhotoUploading = uploadingIndex === index;
                    const isPhotoUploaded = !!uploadedUrls[index];
                    return (
                    <div
                      key={`new-${index}`}
                      className={`relative h-64 inline-block rounded ${photoError ? 'ring-2 ring-red-500' : ''}`}
                      data-photo-status={isPhotoUploading ? 'uploading' : isPhotoUploaded ? 'uploaded' : photoError ? photoError.kind : 'pending'}
                    >
                      <Image
                        src={preview}
                        alt={`Preview ${index + 1}`}
                        fill
                        className="object-contain"
                      />
                      {!isUploading && !isSaved && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeImage(index);
                          }}
                          className="absolute top-2 right-2 bg-red-500 text-white rounded-full p-1 hover:bg-red-600"
                          title="Remove this photo"
                        >
                          ✕
                        </button>
                      )}
                      {/* Upload status of this photo */}
                      {isPhotoUploading && (
                        <div className="absolute inset-x-0 bottom-0 bg-black/70 text-white text-xs px-2 py-1.5 text-left">
                          <div>Uploading… {uploadingPercent}%</div>
                          <div className="mt-1 h-1 bg-white/30 rounded">
                            <div className="h-1 bg-white rounded" style={{ width: `${uploadingPercent}%` }}></div>
                          </div>
                        </div>
                      )}
                      {!isPhotoUploading && isPhotoUploaded && (
                        <div className="absolute inset-x-0 bottom-0 bg-emerald-700/90 text-white text-xs px-2 py-1.5 text-left">
                          ✓ Uploaded
                        </div>
                      )}
                      {!isPhotoUploading && !isPhotoUploaded && photoError && (
                        <div className="absolute inset-x-0 bottom-0 bg-red-600/95 text-white text-xs px-2 py-1.5 text-left">
                          <div className="font-semibold">
                            {photoError.kind === 'rejected' ? '✕ Rejected' : '✕ Failed'}
                          </div>
                          <div>{photoError.message}</div>
                          <div className="mt-0.5">
                            {photoError.kind === 'rejected'
                              ? 'This photo cannot be uploaded. Remove it with ✕.'
                              : 'Press "Retry" below to try again.'}
                          </div>
                        </div>
                      )}
                      {!isPhotoUploading && !isPhotoUploaded && !photoError && isUploading && (
                        <div className="absolute inset-x-0 bottom-0 bg-black/50 text-white text-xs px-2 py-1.5 text-left">
                          Waiting…
                        </div>
                      )}
                    </div>
                    );
                  })}
                </div>
              </>
            )}
            
            {/* Show upload prompt if no images are selected */}
            {(!previews || previews.length === 0) && (!existingImages || existingImages.length === 0) && (
              <div className="py-12">
                <svg className="mx-auto h-12 w-12 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
                </svg>
                <p className="mt-2">Click to upload vegetation record images or drag and drop files here</p>
                <p className="mt-1 text-xs text-gray-500">
                  Up to {MAX_IMAGES_PER_RECORD} photos, max {formatMegabytes(MAX_IMAGE_BYTES)} and {MAX_IMAGE_MEGAPIXELS} MP each (JPG, PNG, HEIC, WebP). Photos are stored at original quality.
                </p>
              </div>
            ) }
            
            {/* Always visible add more button when there are already images */}
            {((previews && previews.length > 0) || (existingImages && existingImages.length > 0)) && (
              <button 
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  triggerFileInput();
                }}
                className="mt-4 flex items-center justify-center w-full py-2 bg-emerald-50 hover:bg-emerald-100 border border-dashed border-emerald-300 rounded text-emerald-700 transition-all duration-200"
              >
                <svg className="w-5 h-5 mr-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
                </svg>
                Add Images
              </button>
            )}
            
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileChange}
              accept={FILE_INPUT_ACCEPT}
              multiple
              className="hidden"
              onClick={(e) => {
                // This prevents the file input from capturing click events from elements below it
                e.stopPropagation();
              }}
            />
          </div>
        </div>
        
        {/* Progress bar for upload */}
        {isUploading && (
          <div className="mb-4">
            {uploadStatus && <p className="text-sm text-gray-700 mb-1">{uploadStatus}</p>}
            <div className="w-full bg-gray-200 rounded-full h-2.5">
              <div 
                className="bg-emerald-700 h-2.5 rounded-full transition-all duration-300" 
                style={{ width: `${uploadProgress}%` }}
              ></div>
            </div>
          </div>
        )}
        
        {/* Alliance first: choosing it fills in the order and class below. */}
        <p className="mb-2 text-sm text-gray-600">
          Start with the alliance if you know it: the order and class are then filled in automatically.
          At least one of the three fields is required.
        </p>
        {/* Vegetation Alliance (optional) */}
        <div className="mb-4">
          <label htmlFor="vegAlliance" className="block text-sm font-medium text-gray-700 mb-1">
            Vegetation alliance
          </label>
          <VegUnitCombobox
            id="vegAlliance"
            type="alliance"
            value={vegAlliance}
            confirmedValue={lastValidAlliance}
            classCode={vegClassCode}
            orderCode={vegOrderCode}
            onTextChange={editVeg('alliance', setVegAlliance)}
            onUnchecked={keepUnchecked('alliance')}
            warning={vegWarnings.alliance}
            onSelect={selectAllianceSuggestion}
            outsideLabel={`In other ${vegOrderCode ? 'orders' : 'classes'}: choosing one will also change your order and class`}
            onEmpty={handleAllianceEmpty}
            onInvalid={() => setVegAlliance(lastValidAlliance)}
            placeholder={
              vegOrderCode
                ? 'Click to select a vegetation alliance (filtered by order)...'
                : vegClassCode
                  ? 'Click to select a vegetation alliance (filtered by class)...'
                  : 'Type or select — order and class will be auto-filled'
            }
          />
        </div>

        {/* Vegetation Order (optional) */}
        <div className="mb-4">
          <label htmlFor="vegOrder" className="block text-sm font-medium text-gray-700 mb-1">
            Vegetation order
          </label>
          <VegUnitCombobox
            id="vegOrder"
            type="order"
            value={vegOrder}
            confirmedValue={lastValidOrder}
            classCode={vegClassCode}
            onTextChange={editVeg('order', setVegOrder)}
            onUnchecked={keepUnchecked('order')}
            warning={vegWarnings.order}
            onSelect={(unit) => selectOrderSuggestion(unit.name_without_authority, unit.code)}
            onEmpty={handleOrderEmpty}
            onInvalid={() => setVegOrder(lastValidOrder)}
            placeholder={vegClassCode ? 'Click to select a vegetation order...' : 'Type or select — class will be auto-filled'}
          />
        </div>

        {/* Vegetation Class (mandatory; filled in automatically from the alliance or order) */}
        <div className="mb-4">
          <label htmlFor="vegClass" className="block text-sm font-medium text-gray-700 mb-1">
            Vegetation class <span className="text-red-500">*</span>
          </label>
          <VegUnitCombobox
            id="vegClass"
            type="class"
            value={vegClass}
            confirmedValue={lastValidClass}
            onTextChange={editVeg('class', setVegClass)}
            onUnchecked={keepUnchecked('class')}
            warning={vegWarnings.class}
            onSelect={(unit) => selectClassSuggestion(unit.name_without_authority, unit.code)}
            onEmpty={handleClassEmpty}
            onInvalid={() => setVegClass(lastValidClass)}
            placeholder="Click to select a vegetation class..."
            required
          />
        </div>

        <div className="mb-4">
          <label className="block text-sm font-medium text-gray-700 mb-1">
            GPS Coordinates
            {isGeocodingLocation && (
              <span className="ml-2 text-xs text-emerald-700">
                (Looking up location...)
              </span>
            )}
          </label>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="latitude" className="block text-xs text-gray-600 mb-1">
                Latitude <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                id="latitude"
                className="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-emerald-600 focus:border-emerald-600"
                value={latitude}
                onChange={(e) => setLatitude(e.target.value)}
                placeholder="e.g., 28.6139"
                required
              />
            </div>
            <div>
              <label htmlFor="longitude" className="block text-xs text-gray-600 mb-1">
                Longitude <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                id="longitude"
                className="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-emerald-600 focus:border-emerald-600"
                value={longitude}
                onChange={(e) => setLongitude(e.target.value)}
                placeholder="e.g., 77.2090"
                required
              />
            </div>
          </div>
          <div className="mt-3">
            <label htmlFor="coordinateUncertainty" className="block text-xs text-gray-600 mb-1">
              Coordinate uncertainty (metres) <span className="text-gray-400">(optional)</span>
            </label>
            <input
              type="number"
              id="coordinateUncertainty"
              className="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-emerald-600 focus:border-emerald-600"
              value={coordinateUncertainty}
              onChange={(e) => setCoordinateUncertainty(e.target.value)}
              min="0"
              max={MAX_COORDINATE_UNCERTAINTY_M}
              step="any"
              placeholder="e.g., 25"
            />
            <p className="text-xs text-gray-500 mt-1">
              Radius around the point within which the true location lies (max {MAX_COORDINATE_UNCERTAINTY_M.toLocaleString('en-US')} m). Shown as a circle on the map.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowMap(!showMap)}
            className="mt-2 flex items-center text-sm text-emerald-700 hover:text-emerald-900"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7" />
            </svg>
            {showMap ? "Hide map" : "Select coordinates from map"}
          </button>          {/* EXIF Data Info */}
          {isLoadingExif && (
            <div className="mt-2 text-sm">
              <div className="flex items-center text-emerald-700">
                <svg className="animate-spin -ml-1 mr-2 h-4 w-4 text-emerald-700" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                </svg>
                Extracting EXIF data from photos...
              </div>
            </div>
          )}
          
          {exifData && !isLoadingExif && (
            <div className="mt-2 text-sm">
              <div className="flex items-center mb-2">
                <input
                  type="checkbox"
                  id="useExifData"
                  checked={useExifData}
                  onChange={() => {
                    // Simply toggle the useExifData value
                    // The useEffect hook will handle the form field updates
                    skipExifForRef.current = null;
                    setUseExifData(!useExifData);
                  }}
                  className="mr-2"
                />
                <label htmlFor="useExifData" className="text-emerald-700 font-medium">
                  Use EXIF data from photos
                </label>
              </div>
              {exifData && useExifData && (
                <div className="bg-emerald-50 p-3 rounded border border-emerald-100">
                  <p className="font-medium text-emerald-900 mb-1">Photo EXIF Data Found:</p>
                  <ul className="list-disc list-inside text-emerald-800 space-y-1">
                    {exifData.latitude && exifData.longitude && (
                      <li>GPS: {exifData.latitude.toFixed(2)}, {exifData.longitude.toFixed(2)}</li>
                    )}
                    {exifData.DateTimeOriginal && (
                      <li>Date Taken: {new Date(exifData.DateTimeOriginal).toLocaleDateString()}</li>
                    )}
                    {exifData.Make && exifData.Model && (
                      <li>Camera: {exifData.Make} {exifData.Model}</li>
                    )}
                  </ul>
                </div>
              )}
            </div>
          )}
          
          {showMap && (
            <div className="border border-gray-300 rounded-md mt-2 overflow-hidden" style={{ height: '400px' }}>
              <MapSelector 
                currentCoordinate={latitude && longitude ? `${latitude},${longitude}` : ''} 
                onSelectCoordinate={(value, stateValue, countryValue) => {
                  const coords = value.split(',');
                  if (coords.length === 2) {
                    // The map already looked up the location: use it and skip
                    // the second lookup the coordinate change would start.
                    if (stateValue || countryValue) {
                      locatedCoordsRef.current = `${parseFloat(coords[0])},${parseFloat(coords[1])}`;
                      applyAutoLocation(stateValue, countryValue);
                    }
                    setLatitude(coords[0].trim());
                    setLongitude(coords[1].trim());
                  }
                }}
              />
            </div>
          )}
        </div>
        
        <div className="mb-4">
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Location
          </label>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="state" className="block text-xs text-gray-600 mb-1">
                State/Region, Municipality, Site name <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                id="state"
                className="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-emerald-600 focus:border-emerald-600"
                value={state}
                onChange={(e) => setState(e.target.value)}
                placeholder="e.g., Bavaria"
                required
              />
            </div>
            <div>
              <label htmlFor="country" className="block text-xs text-gray-600 mb-1">
                Country <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                id="country"
                className="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-emerald-600 focus:border-emerald-600"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="e.g., Germany"
                required
              />
            </div>
          </div>
          {locationSuggestion && (
            <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-gray-600">
              <span>
                Location suggests:{' '}
                <span className="font-medium text-gray-800">
                  {[locationSuggestion.state, locationSuggestion.country].filter(Boolean).join(', ')}
                </span>
              </span>
              <button
                type="button"
                onClick={applySuggestedLocation}
                className="font-medium text-emerald-700 hover:text-emerald-900 underline"
              >
                Use this
              </button>
            </div>
          )}
        </div>
        
        <div className="mb-4">
          <label htmlFor="date" className="block text-sm font-medium text-gray-700 mb-1">
            Date
          </label>
          <input
            type="date"
            id="date"
            className="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-emerald-600 focus:border-emerald-600"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
        
        <div className="mb-4">
          <label htmlFor="dominantSpecies1" className="block text-sm font-medium text-gray-700 mb-1">
            Dominant species 1
          </label>
          <SpeciesCombobox
            id="dominantSpecies1"
            value={dominantSpecies1}
            savedValue={savedSpecies[0]}
            onChange={setDominantSpecies1}
            placeholder="Type to search the species list..."
          />
        </div>
        
        <div className="mb-4">
          <label htmlFor="dominantSpecies2" className="block text-sm font-medium text-gray-700 mb-1">
            Dominant species 2
          </label>
          <SpeciesCombobox
            id="dominantSpecies2"
            value={dominantSpecies2}
            savedValue={savedSpecies[1]}
            onChange={setDominantSpecies2}
            placeholder="Type to search the species list..."
          />
        </div>
        
        <div className="mb-4">
          <label htmlFor="dominantSpecies3" className="block text-sm font-medium text-gray-700 mb-1">
            Dominant species 3
          </label>
          <input
            type="text"
            id="dominantSpecies3"
            className="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-emerald-600 focus:border-emerald-600"
            value={dominantSpecies3}
            onChange={(e) => setDominantSpecies3(e.target.value)}
            placeholder="Enter a species that is not on the list"
          />
        </div>
        
        <div className="mb-4">
          <label htmlFor="notes" className="block text-sm font-medium text-gray-700 mb-1">
            Notes
          </label>
          <textarea
            id="notes"
            rows="3"
            className="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-emerald-600 focus:border-emerald-600"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Add any additional notes"
          ></textarea>
        </div>
        
        {/* License agreement: whenever photos are being uploaded, so also when
            new photos are added to an existing record */}
        {(!isEditing || selectedFiles?.length > 0) && (
          <p className="mb-4 text-sm text-gray-700">
            By uploading vegetation images with associated information to VEGIF, I agree that they will be published under the CC BY 4.0 license, which allows anyone to copy, share, and adapt the images for any purpose, provided they cite my name as the image creator. I also agree that selected images will be published in the FloraVeg.EU database, citing my name as the image creator.
          </p>
        )}

        {/* Repeat status next to the buttons, where the user is when submitting */}
        {isUploading && uploadStatus && (
          <p className="text-sm text-gray-700 mb-2 text-right" aria-live="polite">{uploadStatus}</p>
        )}
        {error && !isUploading && (
          <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded mb-3" role="alert">
            {error}
          </div>
        )}
        {success && (
          <div className="bg-green-100 border border-green-400 text-green-700 px-4 py-3 rounded mb-3" role="status">
            {success}
          </div>
        )}

        {hasUnsavedChanges && draftStatus && (
          <p className={`mb-2 text-right text-xs ${draftStatus.failed || draftStatus.photosNotKept ? 'text-amber-700' : 'text-gray-500'}`} data-draft-status>
            {draftStatus.failed
              ? 'This browser cannot keep a draft. Please do not close this page before saving.'
              : `Draft kept in this browser, ${new Date(draftStatus.savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`
                + (draftStatus.photosNotKept ? ` No space for ${plural(draftStatus.photosNotKept, 'photo')}: only the text is safe.` : '')}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => { if (!hasUnsavedChanges || confirmLeaving()) router.push('/habitats'); }}
            disabled={isUploading || isSaved}
            title={isUploading ? 'Wait until the upload has finished' : undefined}
            className="mr-2 px-4 py-2 bg-gray-200 text-gray-800 rounded-md hover:bg-gray-300 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-gray-500 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isUploading || isSaved || rejectedCount > 0}
            className="px-4 py-2 bg-emerald-700 text-white rounded-md hover:bg-emerald-800 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-emerald-600 disabled:opacity-50"
          >
            {submitLabel}
          </button>
        </div>
      </form>

      {offeredDraft && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4" style={{ zIndex: 10000 }}
          role="dialog" aria-modal="true" aria-labelledby="draft-title">
          <div className="bg-white rounded-lg max-w-md w-full p-6 shadow-xl">
            <h3 id="draft-title" className="text-lg font-semibold text-gray-900 mb-2">You have an unsaved record</h3>
            <p className="text-gray-700 mb-6">
              Last changed {new Date(offeredDraft.savedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
              {offeredDraft.photos.length > 0 && `, with ${plural(offeredDraft.photos.length, 'photo')}`}.
              {recordUpdatedAt > offeredDraft.savedAt && ' The saved record was changed after that; restoring replaces those changes in the form.'}
              {hasUnsavedChanges && ' Restoring replaces what is in the form now.'}
              {' '}Do you want to continue with it?
            </p>
            <div className="flex justify-end space-x-3">
              <button type="button" onClick={discardDraft}
                className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 border border-gray-300 rounded-md hover:bg-gray-200">
                Discard
              </button>
              <button type="button" onClick={restoreDraft}
                className="px-4 py-2 text-sm font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-800">
                Restore
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Outside the form: its buttons must not submit the record */}
      <ConfirmationModal
        isOpen={pendingAlliance !== null}
        onClose={cancelPendingAlliance}
        onConfirm={() => {
          applyAlliance(pendingAlliance);
          setPendingAlliance(null);
        }}
        title="Change order and class?"
        message={pendingAlliance && (
          <>
            The alliance <strong>{pendingAlliance.alliance.name_without_authority}</strong> belongs to another
            {' '}group. Choosing it will also set:
            <br />Order: <strong>{pendingAlliance.orderUnit.name_without_authority}</strong>
            <br />Class: <strong>{pendingAlliance.classUnit.name_without_authority}</strong>
          </>
        )}
        confirmText="Change"
        cancelText="Cancel"
      />
    </div>
  );
}
