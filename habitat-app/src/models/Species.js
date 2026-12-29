import mongoose from 'mongoose';

// Species list for "Dominant species 1" and "Dominant species 2".
// Loaded with scripts/import-species.mjs; the app only reads it.
const SpeciesSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true, trim: true },
    // species, subspecies, genus, aggregate, variety, section or form
    rank: { type: String, required: true },
  },
  { collection: 'species' }
);

const Species = mongoose.models.Species || mongoose.model('Species', SpeciesSchema);

export default Species;
