# Upload form drafts

Owner's decision, 29 Dec 2026: users must not lose a filled-in form after a
reload, closed tab or crash. Built on `feature/upload-draft` (from
`feature/refinement-customer-feedback`); to be merged after that branch.

- The unsaved form, with the original photo files, is kept **in the user's
  browser only** (IndexedDB, `src/lib/uploadDraft.js`). No server or database
  change. It is not encrypted.
- Saved 1 second after the last change, and at once when the page is hidden or
  left. One draft per user for a new record and one per edited record.
- Opening the form again asks "Restore" or "Discard". Until answered, nothing
  new is stored.
- Deleted after a successful save, on Discard, on sign-out (asks first) and
  after 30 days. A login that only drops does not delete it. Signing out in
  one tab deletes only the signed-out user's drafts.
- No space for photos: the text is still kept and the form says so.
- Restored photos are not read for date and GPS again, so corrected fields
  stay. Photos already uploaded to Cloudinary are not sent again.
- An alliance, order or class typed without a connection stays in the field and
  is checked when the connection is back, one name after another (a class
  checked while the alliance is still filling in would clear it). Saving waits
  for that check.
- Leaving with unsaved changes asks first.
- The form is a separate one per record (`key` in `HabitatUpload`): going from
  "edit" to "upload new" used to keep the old record's data in the form.

Known limits:

- The app cannot be opened without a connection, and the lists need one. That
  would be a separate, larger step (installable app with the lists on the
  device); ask the customer first whether people fill in the form in the field.
- Two tabs with a new record share one draft; the last change wins.
- Private windows and cleared browser data lose the draft.
- Photos uploaded for a draft that is then discarded stay in Cloudinary (see
  the cleanup point in `upload-security-backlog.md`).
