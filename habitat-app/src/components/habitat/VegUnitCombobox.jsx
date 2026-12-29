'use client';

import { useState, useEffect, useRef, useCallback } from 'react';

const PAGE_SIZE = 100;
const SEARCH_DEBOUNCE_MS = 250;
const SCROLL_THRESHOLD_PX = 60;

/** The unit with this name (ignoring case), or null. Throws when the check could not be made. */
export async function findVegUnitByName(type, name) {
  const response = await fetch(`/api/eu-veg-units/search?${new URLSearchParams({ type, name })}`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  return data.units?.[0] || null;
}

/**
 * Text input with a server-backed, infinitely scrolling dropdown of EU vegetation units
 * (class / order / alliance). The first batch loads on focus, more batches load as the
 * user scrolls to the bottom, and typing re-queries the server so every match is reachable.
 *
 * The parent owns the text and the selection logic:
 *  - onTextChange(text)  — every keystroke
 *  - onSelect(unit)      — a unit was picked (or an exact name was typed and confirmed on blur)
 *  - onEmpty()           — the box was left empty
 *  - onInvalid()         — non-empty text that matches no unit was left in the box
 *  - onUnchecked(text) — the text could not be checked (no connection); the parent checks it later
 * `warning` (optional) is shown under the box.
 * `confirmedValue` is the last valid name, so blur skips the server check when nothing changed.
 * `outsideLabel` (optional): when the list is limited by classCode/orderCode, typed text also
 * lists the matches outside that class/order, in a separate section under this heading.
 */
export default function VegUnitCombobox({
  id,
  type,
  value,
  confirmedValue = '',
  classCode = '',
  orderCode = '',
  placeholder,
  required = false,
  outsideLabel = '',
  onTextChange,
  onSelect,
  onEmpty,
  onInvalid,
  onUnchecked,
  warning = '',
}) {
  const [open, setOpen] = useState(false);
  // Only filter by the text once the user has typed; on focus show the full list
  const [dirty, setDirty] = useState(false);
  const [items, setItems] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  // Matches outside the chosen class/order (only with `outsideLabel`)
  const [outside, setOutside] = useState({ units: [], hasMore: false });
  const requestId = useRef(0);
  const listRef = useRef(null);

  const search = dirty ? value.trim() : '';
  const filterCode = orderCode || classCode;
  const searchOutside = Boolean(outsideLabel && filterCode && search);

  const load = useCallback(async (skip) => {
    // A new first page invalidates anything still in flight
    const myRequest = skip === 0 ? ++requestId.current : requestId.current;
    const params = new URLSearchParams({ type, paged: 'true', limit: String(PAGE_SIZE), skip: String(skip) });
    if (search) params.set('query', search);
    if (classCode && type !== 'class') params.set('classCode', classCode);
    if (orderCode && type === 'alliance') params.set('orderCode', orderCode);

    setLoading(true);
    setLoadFailed(false);
    try {
      const fetchUnits = async (query) => {
        const response = await fetch(`/api/eu-veg-units/search?${query}`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      };
      const everywhere = new URLSearchParams({ type, paged: 'true', limit: String(PAGE_SIZE), query: search });
      const [data, all] = await Promise.all([
        fetchUnits(params),
        skip === 0 && searchOutside ? fetchUnits(everywhere) : null,
      ]);
      if (myRequest !== requestId.current) return;
      if (skip === 0) {
        setOutside({
          units: all ? all.units.filter((unit) => !unit.code.startsWith(filterCode)) : [],
          hasMore: Boolean(all?.hasMore),
        });
      }
      setItems(prev => (skip === 0 ? data.units : [...prev, ...data.units]));
      setHasMore(Boolean(data.hasMore));
    } catch (err) {
      console.error('Error loading EU Veg Units:', err);
      if (myRequest !== requestId.current) return;
      if (skip === 0) {
        setItems([]);
        setOutside({ units: [], hasMore: false });
        setLoadFailed(true);
      }
      setHasMore(false);
    } finally {
      if (myRequest === requestId.current) setLoading(false);
    }
  }, [type, search, classCode, orderCode, filterCode, searchOutside]);

  // (Re)load the first page whenever the dropdown opens or its filters change
  useEffect(() => {
    if (!open) return undefined;
    // Drop any batch still in flight for the previous filter before the debounce fires
    requestId.current += 1;
    const timer = setTimeout(() => {
      if (listRef.current) listRef.current.scrollTop = 0;
      load(0);
    }, search ? SEARCH_DEBOUNCE_MS : 0);
    return () => clearTimeout(timer);
  }, [open, load, search]);

  const handleScroll = (e) => {
    const el = e.currentTarget;
    if (loading || !hasMore) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - SCROLL_THRESHOLD_PX) {
      load(items.length);
    }
  };

  const handleBlur = async () => {
    setOpen(false);
    setDirty(false);
    const text = value.trim();
    if (text === '') {
      onEmpty?.();
      return;
    }
    if (text === confirmedValue) return;

    // The loaded batches may not include this name, so ask the server
    let unit;
    try {
      unit = await findVegUnitByName(type, text);
    } catch {
      // No connection: keep the text
      onUnchecked?.(text);
      return;
    }
    if (unit) onSelect(unit);
    else onInvalid?.();
  };

  const pick = (unit) => {
    setOpen(false);
    setDirty(false);
    onSelect(unit);
  };

  const renderUnit = (unit) => (
    <li
      key={unit._id}
      className="px-4 py-2 hover:bg-gray-100 cursor-pointer"
      onClick={() => pick(unit)}
    >
      <div className="font-medium">{unit.name_without_authority}</div>
      <div className="text-xs text-gray-500">Code: {unit.code}</div>
    </li>
  );
  const showOutside = searchOutside && !loading && (outside.units.length > 0 || outside.hasMore);

  return (
    <div className="relative">
      <input
        type="text"
        id={id}
        className="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-emerald-600 focus:border-emerald-600"
        value={value}
        onChange={(e) => {
          setDirty(true);
          setOpen(true);
          onTextChange(e.target.value);
        }}
        onFocus={() => {
          setDirty(false);
          setOpen(true);
        }}
        onBlur={handleBlur}
        placeholder={placeholder}
        required={required}
        autoComplete="off"
      />
      {open && (
        <ul
          ref={listRef}
          onScroll={handleScroll}
          onMouseDown={(e) => e.preventDefault()}
          className="absolute z-10 bg-white w-full mt-1 border border-gray-300 rounded-md shadow-lg max-h-60 overflow-auto"
        >
          {items.map(renderUnit)}
          {loading && <li className="px-4 py-2 text-sm text-gray-500">Loading...</li>}
          {!loading && items.length === 0 && !showOutside && (
            <li className="px-4 py-2 text-sm text-gray-500">
              {loadFailed
                ? 'The list could not be loaded. You can type the full name; it is checked when the connection is back.'
                : 'No matches'}
            </li>
          )}
          {showOutside && (
            <>
              <li className="px-4 py-2 text-sm text-amber-800 bg-amber-50 border-y border-amber-200">
                {outsideLabel}
              </li>
              {outside.units.map(renderUnit)}
              {outside.hasMore && (
                <li className="px-4 py-2 text-sm text-gray-500">More matches: keep typing to narrow the list</li>
              )}
            </>
          )}
        </ul>
      )}
      {warning && <p className="mt-1 text-sm text-red-600">{warning}</p>}
    </div>
  );
}
