const { body, param, query, validationResult } = require('express-validator');
const { RANKS_BY_SUBSECTION } = require('../config/ranks.json');

const allowedPersonalGrades = [
  'Oficial Almirante',
  'Oficial Superior',
  'Oficial Subalterno',
  ...Object.values(RANKS_BY_SUBSECTION).flat()
];

// Middleware to handle validation errors
const handleValidationErrors = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors: errors.array()
    });
  }
  next();
};

// Validation rules for user signup
const validateSignup = [
  body('name')
    .optional()
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('Name must be between 2 and 100 characters')
    .matches(/^[\p{L}\s]+$/u)
    .withMessage('Name can only contain letters and spaces'),

  body('email')
    .exists()
    .withMessage('Email is required')
    .isEmail()
    .withMessage('Must be a valid email address')
    .normalizeEmail({ gmail_remove_dots: false }),

  body('password')
    .exists()
    .withMessage('Password is required')
    .isLength({ min: 8 })
    .withMessage('Password must be at least 8 characters long')
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/)
    .withMessage('Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character'),

  // inviteToken no longer required for signup

  handleValidationErrors
];

// Validation rules for login
const validateLogin = [
  body('email')
    .isEmail()
    .withMessage('Must be a valid email address')
    .normalizeEmail({ gmail_remove_dots: false }),

  body('password')
    .notEmpty()
    .withMessage('Password is required'),

  handleValidationErrors
];

// Validation rules for password reset request
const validatePasswordResetRequest = [
  body('email')
    .isEmail()
    .withMessage('Must be a valid email address')
    .normalizeEmail({ gmail_remove_dots: false }),

  handleValidationErrors
];

// Validation rules for password reset confirmation
const validatePasswordResetConfirm = [
  body('email')
    .isEmail()
    .withMessage('Must be a valid email address')
    .normalizeEmail({ gmail_remove_dots: false }),

  // Accept either a 6-digit numeric code (preferred) or the older long hex token
  body('token')
    .custom((v) => {
      if (!v) throw new Error('Token is required');
      const s = String(v).trim();
      if (/^[0-9]{8}$/.test(s)) return true; // eight-digit numeric code
      if (/^[0-9]{6}$/.test(s)) return true; // accept unexpired legacy codes during rollout
      if (/^[0-9a-fA-F]{32,64}$/.test(s)) return true; // legacy hex token
      throw new Error('Invalid token format');
    }),

  body('newPassword')
    .isLength({ min: 8 })
    .withMessage('Password must be at least 8 characters long')
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/)
    .withMessage('Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character'),

  handleValidationErrors
];

// Validation rules for creating/updating personal
const validatePersonal = [
  body('nombres')
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('Nombres must be between 2 and 100 characters')
    .matches(/^[\p{L}\s]+$/u)
    .withMessage('Nombres can only contain letters and spaces'),

  body('apellidos')
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('Apellidos must be between 2 and 100 characters')
    .matches(/^[\p{L}\s]+$/u)
    .withMessage('Apellidos can only contain letters and spaces'),

  body('cedula')
    .isLength({ min: 7, max: 12 })
    .withMessage('Cedula must be between 7 and 12 characters')
    .matches(/^[0-9]+$/)
    .withMessage('Cedula must contain only numbers'),

  body('direccion')
    .optional()
    .trim()
    .isLength({ max: 255 })
    .withMessage('Direccion must not exceed 255 characters'),

  body('categoria_id')
    .optional()
    .isInt({ min: 1 })
    .withMessage('Categoria ID must be a positive integer'),

  body('grado')
    .optional()
    .trim()
    .isIn(allowedPersonalGrades)
    .withMessage('Grado must be a valid personal rank'),

  handleValidationErrors
];

// Validation rules for attendance
const validateAttendance = [
  param('id')
    .isInt({ min: 1 })
    .withMessage('Person ID must be a positive integer'),

  body('type')
    .isIn(['in', 'out'])
    .withMessage('Type must be either "in" or "out"'),

  body('timestamp')
    .optional()
    .isISO8601()
    .withMessage('Timestamp must be a valid ISO 8601 date'),

  body('note')
    .optional()
    .trim()
    .isLength({ max: 500 })
    .withMessage('Note must not exceed 500 characters'),

  handleValidationErrors
];

// Validation rules for invite creation
const validateInviteCreation = [
  body('ttlMinutes')
    .optional()
    .isInt({ min: 1, max: 10080 }) // Max 7 days
    .withMessage('TTL minutes must be between 1 and 10080 (7 days)'),

  handleValidationErrors
];

// Validation rules for invite validation
const validateInviteValidation = [
  query('token')
    .isUUID()
    .withMessage('Token must be a valid UUID'),

  handleValidationErrors
];

// Validation rules for personal search
const validatePersonalSearch = [
  query('q')
    .optional()
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('Search query must be between 2 and 100 characters'),

  handleValidationErrors
];

module.exports = {
  validateSignup,
  validateLogin,
  validatePasswordResetRequest,
  validatePasswordResetConfirm,
  validatePersonal,
  validateAttendance,
  validateInviteCreation,
  validateInviteValidation,
  validatePersonalSearch,
  handleValidationErrors
};