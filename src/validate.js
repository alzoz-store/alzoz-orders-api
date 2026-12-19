// Small validation helpers.
// Every problem throws ApiError, and app.js turns it into a JSON error reply.

const STATUSES = ['new', 'in_progress', 'ready', 'delivered', 'cancelled'];

// Which status an order may move to next.
const NEXT_STATUS = {
  new: ['in_progress', 'cancelled'],
  in_progress: ['ready', 'cancelled'],
  ready: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
};

class ApiError extends Error {
  constructor(statusCode, message, field) {
    super(message);
    this.statusCode = statusCode;
    this.field = field;
  }
}

// Required text field.
function text(value, field, { min = 1, max = 200 } = {}) {
  if (typeof value !== 'string' || value.trim().length < min) {
    throw new ApiError(400, `${field} is required and must be at least ${min} character(s)`, field);
  }
  const clean = value.trim();
  if (clean.length > max) {
    throw new ApiError(400, `${field} is too long (max ${max} characters)`, field);
  }
  return clean;
}

// Optional text field. Returns null when empty.
function optionalText(value, field, max = 500) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') {
    throw new ApiError(400, `${field} must be text`, field);
  }
  const clean = value.trim();
  if (clean.length > max) {
    throw new ApiError(400, `${field} is too long (max ${max} characters)`, field);
  }
  return clean === '' ? null : clean;
}

// Egyptian mobile number: 010 / 011 / 012 / 015 + 8 digits.
// Accepts "+20 101 234 5678", "00201012345678", "0101-234-5678".
function phone(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ApiError(400, 'phone is required', 'phone');
  }
  let digits = value.replace(/[^\d]/g, '');
  // "+20 101 234 5678" -> "01012345678"
  if (digits.startsWith('0020')) digits = '0' + digits.slice(4);
  else if (digits.startsWith('20') && digits.length === 12) digits = '0' + digits.slice(2);
  if (!/^01[0125]\d{8}$/.test(digits)) {
    throw new ApiError(400, 'phone must be an Egyptian mobile number like 01012345678', 'phone');
  }
  return digits;
}

// Optional Egyptian mobile number: null when empty, otherwise the same rules as phone().
function optionalPhone(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.trim() === '') return null;
  return phone(value);
}

// Whole number inside a range.
function int(value, field, { min = 0, max = 1000000 } = {}) {
  const n = typeof value === 'string' ? Number(value) : value;
  if (!Number.isInteger(n)) {
    throw new ApiError(400, `${field} must be a whole number`, field);
  }
  if (n < min || n > max) {
    throw new ApiError(400, `${field} must be between ${min} and ${max}`, field);
  }
  return n;
}

// Positive id from a URL or a body field.
function id(value, field = 'id') {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) {
    throw new ApiError(400, `${field} must be a positive whole number`, field);
  }
  return n;
}

// Date as "YYYY-MM-DD" (and it must be a real date).
function date(value, field) {
  const s = String(value);
  const d = new Date(`${s}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) {
    throw new ApiError(400, `${field} must be a real date like 2026-12-17`, field);
  }
  return s;
}

function status(value) {
  if (!STATUSES.includes(value)) {
    throw new ApiError(400, `status must be one of: ${STATUSES.join(', ')}`, 'status');
  }
  return value;
}

module.exports = {
  ApiError,
  STATUSES,
  NEXT_STATUS,
  text,
  optionalText,
  phone,
  optionalPhone,
  int,
  id,
  date,
  status,
};
