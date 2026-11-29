// Which profile details are still missing, and how to check new ones.
import { onlyKeys, name, whatsapp, oneOf, SUBJECTS, GRADES, ValidationError } from './validate.js';
import { isValidTimeZone } from './tz.js';

// Labels shown to the person, in the order they appear on the profile page.
const LABELS = {
  fullName: 'Your full name',
  whatsapp: 'WhatsApp number',
  timeZone: 'Time zone',
  children: 'At least one child',
  subjects: 'Subjects you teach',
  grades: 'Grades you teach',
  bio: 'A short bio',
};

export function missingFields(profile, childCount = 0) {
  const missing = [];
  if (!profile.full_name) missing.push('fullName');
  if (!profile.whatsapp) missing.push('whatsapp');
  if (!profile.time_zone) missing.push('timeZone');
  if (profile.role === 'parent' && childCount < 1) missing.push('children');
  if (profile.role === 'tutor') {
    if (!profile.subjects?.length) missing.push('subjects');
    if (!profile.grades?.length) missing.push('grades');
    if (!profile.bio) missing.push('bio');
  }
  return missing;
}

export function completeness(profile, childCount) {
  const total = profile.role === 'tutor' ? 6 : 4;
  const missing = missingFields(profile, childCount);
  return {
    missing: missing.map((key) => ({ key, label: LABELS[key] })),
    percent: Math.round(((total - missing.length) / total) * 100),
  };
}

export function publicProfile(p) {
  return {
    fullName: p.full_name || '',
    role: p.role,
    tutorStatus: p.tutor_status || null,
    whatsapp: p.whatsapp || '',
    timeZone: p.time_zone || '',
    subjects: p.subjects || [],
    grades: p.grades || [],
    bio: p.bio || '',
  };
}

function listOf(v, allowed, field, label) {
  if (!Array.isArray(v) || v.length > allowed.length) throw new ValidationError(field, `Please choose ${label} from the list.`);
  return [...new Set(v.map((x) => oneOf(x, allowed, field, `Please choose ${label} from the list.`)))];
}

// Checks the profile form. Empty optional values clear the field.
export function validateProfile(body, role) {
  onlyKeys(body, ['fullName', 'whatsapp', 'timeZone', 'subjects', 'grades', 'bio']);
  const out = { full_name: name(body.fullName, 'fullName', 'your full name') };
  out.whatsapp = body.whatsapp ? whatsapp(body.whatsapp) : null;
  if (body.timeZone) {
    if (!isValidTimeZone(body.timeZone)) throw new ValidationError('timeZone', 'Please choose your time zone from the list.');
    out.time_zone = body.timeZone;
  } else {
    out.time_zone = null;
  }
  if (role === 'tutor') {
    out.subjects = body.subjects === undefined ? [] : listOf(body.subjects, SUBJECTS, 'subjects', 'subjects');
    out.grades = body.grades === undefined ? [] : listOf(body.grades, GRADES, 'grades', 'grades');
    if (body.bio !== undefined && body.bio !== null && typeof body.bio !== 'string') throw new ValidationError('bio', 'Please check your bio.');
    const bio = (body.bio || '').normalize('NFC').replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '').trim();
    if (bio.length > 600) throw new ValidationError('bio', 'Please keep your bio under 600 characters.');
    out.bio = bio || null;
  }
  return out;
}
