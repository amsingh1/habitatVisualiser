import LayoutWrapper from '@/components/layout-wrapper';

export const metadata = {
  title: 'About - VEGIF',
  description: 'About VEGIF (Vegetation Image Facility), a platform for sharing images of European vegetation types.',
};

// Public page: no login needed.
export default function AboutPage() {
  return (
    <LayoutWrapper>
      <div className="max-w-3xl px-4 sm:px-0">
        <h1 className="text-2xl font-extrabold text-stone-900">About</h1>
        <div className="mt-6 space-y-5 text-base leading-relaxed text-stone-700">
          <p>
            VEGIF (Vegetation Image Facility) is a platform for sharing images of European vegetation types assigned to phytosociological syntaxa (alliances, orders, and classes). It uses the vegetation classification system of EuroVegChecklist (Mucina et al. 2016, Appl. Veg. Sci.), as updated in the FloraVeg.EU database. Its aim is to advance knowledge of European vegetation in both research and education.
          </p>
          <p>
            All images in VEGIF are published under the CC BY 4.0 license, which allows anyone to copy, share, and adapt the images for any purpose, provided they give proper credit to the image creator and the VEGIF platform.
          </p>
          <p>
            The platform was developed by Amit Singh in collaboration with Patrícia Singh and Milan Chytrý in 2026. It is managed by the Vegetation Science Group at Masaryk University, Brno, Czech Republic, in collaboration with the IAVS Working Group European Vegetation Survey.
          </p>
        </div>
      </div>
    </LayoutWrapper>
  );
}
