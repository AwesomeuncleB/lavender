// Tutor weekly hours. Edit this file to change when lessons can be booked.
// All times are in the tutor's time zone below. Use 24-hour "HH:MM".
// Each day can have several blocks. An empty list means no lessons that day.
// Visitors always see these times converted to their own time zone.

export const TUTOR_TIME_ZONE = 'Africa/Lagos';

export const WEEKLY_HOURS = {
  monday:    [['09:00', '12:00'], ['15:00', '19:00']],
  tuesday:   [['09:00', '12:00'], ['15:00', '19:00']],
  wednesday: [['09:00', '12:00'], ['15:00', '19:00']],
  thursday:  [['09:00', '12:00'], ['15:00', '19:00']],
  friday:    [['09:00', '12:00']],
  saturday:  [['10:00', '14:00']],
  sunday:    [],
};

// Every booking is a 30-minute session.
export const SLOT_MINUTES = 30;
// How far ahead parents can book, in days.
export const BOOKING_WINDOW_DAYS = 21;
// Parents cannot book a slot that starts sooner than this.
export const MIN_NOTICE_HOURS = 12;
// Free time kept between two lessons.
export const BUFFER_MINUTES = 0;
