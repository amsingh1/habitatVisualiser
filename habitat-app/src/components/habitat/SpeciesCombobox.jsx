'use client';

import { useState, useEffect, useRef } from 'react';

const MIN_QUERY_LENGTH = 2;
const SEARCH_DEBOUNCE_MS = 250;

export const notOnListMessage = (text) =>
  `"${text}" is not on the species list. Choose a name from the list, or enter it in "Dominant species 3".`;

/**
 * Looks a name up in the species list.
 * Returns the name as written in the list, '' if it is not there, or the text
 * itself when no list is loaded. Throws when the check could not be made.
 */
export async function findSpeciesName(text) {
  const response = await fetch(`/api/species/search?${new URLSearchParams({ name: text })}`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  if (!data.available) return text;
  return data.species[0]?.name || '';
}

/**
 * Text input with suggestions from the species list.
 * `savedValue` is the name already on the record being edited: it stays
 * allowed even if it is not on the list. The form checks again on submit.
 */
export default function SpeciesCombobox({ id, value, savedValue = '', placeholder, onChange }) {
  const [open, setOpen] = useState(false);
  // null = nothing searched yet
  const [items, setItems] = useState(null);
  const [available, setAvailable] = useState(true);
  const [warning, setWarning] = useState('');
  const latestValue = useRef(value);

  useEffect(() => {
    latestValue.current = value;
  }, [value]);

  const search = value.trim();

  useEffect(() => {
    if (!open || search.length < MIN_QUERY_LENGTH) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/species/search?${new URLSearchParams({ query: search })}`, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        setAvailable(data.available);
        setItems(data.species);
      } catch (err) {
        if (err.name === 'AbortError') return;
        console.error('Error loading species:', err);
        setItems(null);
      }
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, search]);

  const handleBlur = async () => {
    setOpen(false);
    if (!search || search === savedValue.trim()) return;
    try {
      const name = await findSpeciesName(search);
      // Ignore the answer if the text was changed in the meantime
      if (latestValue.current.trim() !== search) return;
      if (name) onChange(name);
      else setWarning(notOnListMessage(search));
    } catch {
      // No connection: the form checks again on submit
    }
  };

  const pick = (name) => {
    setOpen(false);
    setWarning('');
    onChange(name);
  };

  const showList = open && available && items !== null && search.length >= MIN_QUERY_LENGTH;

  return (
    <div className="relative">
      <input
        type="text"
        id={id}
        className="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-emerald-600 focus:border-emerald-600"
        value={value}
        onChange={(e) => {
          setWarning('');
          setOpen(true);
          onChange(e.target.value);
        }}
        onFocus={() => setOpen(true)}
        onBlur={handleBlur}
        placeholder={placeholder}
        autoComplete="off"
      />
      {showList && (
        <ul
          onMouseDown={(e) => e.preventDefault()}
          className="absolute z-10 bg-white w-full mt-1 border border-gray-300 rounded-md shadow-lg max-h-60 overflow-auto"
        >
          {items.map((item) => (
            <li
              key={item._id}
              className="px-4 py-2 hover:bg-gray-100 cursor-pointer"
              onClick={() => pick(item.name)}
            >
              {item.name}
            </li>
          ))}
          {items.length === 0 && (
            <li className="px-4 py-2 text-sm text-gray-500">No matches</li>
          )}
        </ul>
      )}
      {warning && <p className="mt-1 text-sm text-red-600">{warning}</p>}
    </div>
  );
}
