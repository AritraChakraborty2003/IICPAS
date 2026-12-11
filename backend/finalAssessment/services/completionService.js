/** Eligibility = course completed (rule lives in config.isCourseComplete). */
'use strict';
const config = require('../config/finalAssessment.config');
const { loadCourseStructure } = require('./bankService');

async function checkCompletion(studentId, courseId) {
  const course = await loadCourseStructure(courseId);
  if (!course) return { complete: false, percent: 0, missing: ['Course not found'], course: null };
  const r = await config.isCourseComplete({ studentId, courseId, requiredTopicIds: course.requiredTopicIds, course });
  return { ...r, course };
}

module.exports = { checkCompletion };
