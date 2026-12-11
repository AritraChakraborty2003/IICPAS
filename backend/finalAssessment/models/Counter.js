/** Atomic sequence counter for certificate numbers (one row per prefix+code+year). */
'use strict';
const mongoose = require('mongoose');

const CounterSchema = new mongoose.Schema(
  { _id: String, seq: { type: Number, default: 0 } },
  { collection: 'fa_counters', versionKey: false }
);

const Counter = mongoose.models.FaCounter || mongoose.model('FaCounter', CounterSchema);

/** Returns the next integer for `key` atomically (safe with several servers). */
Counter.next = async function next(key) {
  const doc = await Counter.findOneAndUpdate({ _id: key }, { $inc: { seq: 1 } }, { new: true, upsert: true }).lean();
  return doc.seq;
};

module.exports = Counter;
