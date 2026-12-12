// Red message under a form field. `id` is referenced by the field's
// aria-describedby so screen readers read the message with the field.
export default function FieldError({ id, message }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-1 mb-2 text-sm text-red-700" role="alert">
      {message}
    </p>
  );
}

// Border colours for a field with or without an error.
export function fieldBorder(hasError) {
  return hasError
    ? 'border-red-500 focus:ring-red-600 focus:border-red-600'
    : 'border-gray-300 focus:ring-emerald-600 focus:border-emerald-600';
}
