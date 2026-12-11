/**
 * LOCAL DEV ONLY. Registers loose stand-in models (Course, User, demo bank)
 * when your real models are not loaded, so the dev server and seed script
 * work on an empty local MongoDB. In your real app, your own models are used.
 */
'use strict';
const mongoose = require('mongoose');
const config = require('../config/finalAssessment.config');

function loose(name, collection) {
  if (mongoose.models[name]) return mongoose.models[name];
  return mongoose.model(name, new mongoose.Schema({}, { strict: false, collection, timestamps: true }));
}

function registerDevModels() {
  return {
    Course: loose(config.course.modelName, 'courses'),
    User: loose(config.student.modelName, 'users'),
    DemoBank: loose('FaDemoBank', 'fa_demo_banks'),
  };
}

module.exports = { registerDevModels };
