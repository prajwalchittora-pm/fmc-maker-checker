'use strict';

const INDIAN_STATES = new Set([
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh',
  'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka',
  'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram',
  'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu',
  'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
  'Andaman and Nicobar Islands', 'Chandigarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi',
  'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry',
]);

function runContact(fields) {
  const results = [];

  // --- Phone number ---
  const phone = fields.phone;
  if (!phone) {
    results.push({
      field: 'Phone Number',
      value: null,
      status: 'warn',
      severity: 'info',
      message: 'Phone number is missing.',
    });
  } else {
    // Strip all non-digits
    let digits = String(phone).replace(/\D/g, '');
    // Remove country code 91 or leading 0
    if (digits.startsWith('91') && digits.length > 10) digits = digits.slice(2);
    if (digits.startsWith('0')) digits = digits.slice(1);

    if (digits.length !== 10) {
      results.push({
        field: 'Phone Number',
        value: phone,
        status: 'fail',
        severity: 'info',
        message: `Phone number "${phone}" has ${digits.length} digits after formatting — expected 10.`,
      });
    } else if (/^[012]/.test(digits)) {
      results.push({
        field: 'Phone Number',
        value: phone,
        status: 'fail',
        severity: 'info',
        message: `Phone number "${phone}" starts with an invalid prefix (${digits[0]}).`,
      });
    } else {
      results.push({
        field: 'Phone Number',
        value: phone,
        status: 'pass',
        severity: 'info',
        message: 'Looks good.',
      });
    }
  }

  // --- Website URL ---
  const website = fields.website;
  if (!website) {
    results.push({
      field: 'Website URL',
      value: null,
      status: 'warn',
      severity: 'info',
      message: 'Website URL is missing.',
    });
  } else if (!website.startsWith('http://') && !website.startsWith('https://')) {
    results.push({
      field: 'Website URL',
      value: website,
      status: 'fail',
      severity: 'info',
      message: `Website URL "${website}" is missing the protocol (https://).`,
    });
  } else if (!website.includes('.')) {
    results.push({
      field: 'Website URL',
      value: website,
      status: 'fail',
      severity: 'info',
      message: `Website URL "${website}" does not contain a domain (no dot found).`,
    });
  } else {
    results.push({
      field: 'Website URL',
      value: website,
      status: 'pass',
      severity: 'info',
      message: 'Looks good.',
    });
  }

  // --- Address ---
  const address = fields.address;
  if (!address) {
    results.push({
      field: 'Address',
      value: null,
      status: 'warn',
      severity: 'info',
      message: 'Address is missing.',
    });
  } else if (address.length < 20) {
    results.push({
      field: 'Address',
      value: address,
      status: 'warn',
      severity: 'info',
      message: 'Address is too short to be a real address.',
    });
  } else if (!/\d{6}/.test(address)) {
    results.push({
      field: 'Address',
      value: address,
      status: 'warn',
      severity: 'info',
      message: 'Address is missing a 6-digit PIN code.',
    });
  } else {
    results.push({
      field: 'Address',
      value: address,
      status: 'pass',
      severity: 'info',
      message: 'Looks good.',
    });
  }

  // --- State ---
  const state = fields.state;
  if (!state) {
    results.push({
      field: 'State',
      value: null,
      status: 'warn',
      severity: 'info',
      message: 'State could not be extracted from the location.',
    });
  } else if (!INDIAN_STATES.has(state)) {
    results.push({
      field: 'State',
      value: state,
      status: 'warn',
      severity: 'info',
      message: `State "${state}" is not a recognised Indian state or UT name.`,
    });
  } else {
    results.push({
      field: 'State',
      value: state,
      status: 'pass',
      severity: 'info',
      message: 'Looks good.',
    });
  }

  return results;
}

module.exports = { runContact };
