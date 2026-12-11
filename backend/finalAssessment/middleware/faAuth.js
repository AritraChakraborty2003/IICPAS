/**
 * Auth adapters for the Final Assessment routes.
 * ------------------------------------------------
 * BEST OPTION (production): reuse your existing middlewares. Replace the two
 * exports at the bottom, e.g.
 *
 *   const { protect, adminOnly } = require('../middleware/authMiddleware'); // TODO(dev)
 *   module.exports = {
 *     requireStudent: [protect, (req, res, next) => { req.faUserId = String(req.user._id); next(); }],
 *     requireAdmin:   [protect, adminOnly, (req, res, next) => { req.faAdminId = String(req.user._id); next(); }],
 *   };
 *
 * Every Final Assessment handler only needs req.faUserId (student) or
 * req.faAdminId (admin). The default below verifies a Bearer JWT itself.
 */
'use strict';
const jwt = require('jsonwebtoken');
const config = require('../config/finalAssessment.config');

function bearer(req) {
  const h = req.headers.authorization || '';
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : (req.cookies && req.cookies.token) || null;
}

function idFrom(payload) {
  for (const c of config.auth.idClaims) {
    const v = c.split('.').reduce((o, k) => (o ? o[k] : undefined), payload);
    if (v) return String(v);
  }
  if (payload.user && payload.user._id) return String(payload.user._id);
  if (payload.user && payload.user.id) return String(payload.user.id);
  return null;
}

function requireStudent(req, res, next) {
  const token = bearer(req);
  if (!token) return res.status(401).json({ message: 'Please log in' });
  try {
    if (!config.auth.jwtSecret) throw new Error('JWT_SECRET not set');
    const payload = jwt.verify(token, config.auth.jwtSecret);
    const id = idFrom(payload);
    if (!id) throw new Error('No user id in token');
    req.faUserId = id;
    req.faTokenPayload = payload;
    return next();
  } catch (e) {
    return res.status(401).json({ message: 'Session expired. Please log in again.' });
  }
}

function requireAdmin(req, res, next) {
  const token = bearer(req);
  if (!token) return res.status(401).json({ message: 'Admin login required' });
  try {
    const payload = jwt.verify(token, config.auth.adminJwtSecret);
    const role = String(payload[config.auth.adminRoleClaim] || (payload.user && payload.user.role) || '').toLowerCase();
    if (!config.auth.adminRoleValues.includes(role) && payload.isAdmin !== true) {
      return res.status(403).json({ message: 'Admins only' });
    }
    req.faAdminId = idFrom(payload) || 'admin';
    return next();
  } catch (e) {
    return res.status(401).json({ message: 'Admin session expired' });
  }
}

/** Accepts either a student (owner) or an admin token; used for PDF download. */
function requireStudentOrAdmin(req, res, next) {
  const token = bearer(req);
  if (!token) return res.status(401).json({ message: 'Please log in' });
  try {
    const p = jwt.verify(token, config.auth.adminJwtSecret);
    const role = String(p[config.auth.adminRoleClaim] || '').toLowerCase();
    if (config.auth.adminRoleValues.includes(role) || p.isAdmin === true) {
      req.faAdminId = idFrom(p) || 'admin';
      return next();
    }
  } catch (e) {
    /* not an admin token, try student */
  }
  return requireStudent(req, res, next);
}

module.exports = { requireStudent, requireAdmin, requireStudentOrAdmin };
