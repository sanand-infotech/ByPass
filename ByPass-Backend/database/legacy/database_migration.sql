-- Database Migration: Add separate date and time columns for trips
-- This migration separates the timestamp fields into date and time components

-- Add new date columns (date only, no time)
ALTER TABLE trips ADD COLUMN trip_date DATE;
ALTER TABLE trips ADD COLUMN appointment_date DATE;
ALTER TABLE trips ADD COLUMN return_trip_date DATE;
ALTER TABLE trips ADD COLUMN return_appointment_date DATE;

-- Add new time columns (time only, no date)
ALTER TABLE trips ADD COLUMN trip_time_only TIME;
ALTER TABLE trips ADD COLUMN appointment_time_only TIME;
ALTER TABLE trips ADD COLUMN return_trip_time_only TIME;
ALTER TABLE trips ADD COLUMN return_appointment_time_only TIME;

-- Populate the new columns from existing timestamp data
UPDATE trips 
SET 
  trip_date = DATE(trip_time),
  trip_time_only = CASE 
    WHEN trip_time IS NOT NULL THEN trip_time::time 
    ELSE NULL 
  END
WHERE trip_time IS NOT NULL;

UPDATE trips 
SET 
  appointment_date = DATE(appointment_time),
  appointment_time_only = CASE 
    WHEN appointment_time IS NOT NULL THEN appointment_time::time 
    ELSE NULL 
  END
WHERE appointment_time IS NOT NULL;

UPDATE trips 
SET 
  return_trip_date = DATE(return_trip_time),
  return_trip_time_only = CASE 
    WHEN return_trip_time IS NOT NULL THEN return_trip_time::time 
    ELSE NULL 
  END
WHERE return_trip_time IS NOT NULL;

UPDATE trips 
SET 
  return_appointment_date = DATE(return_appointment_time),
  return_appointment_time_only = CASE 
    WHEN return_appointment_time IS NOT NULL THEN return_appointment_time::time 
    ELSE NULL 
  END
WHERE return_appointment_time IS NOT NULL;

-- Create indexes for better query performance
CREATE INDEX idx_trips_trip_date ON trips(trip_date);
CREATE INDEX idx_trips_appointment_date ON trips(appointment_date);
CREATE INDEX idx_trips_return_trip_date ON trips(return_trip_date);
CREATE INDEX idx_trips_return_appointment_date ON trips(return_appointment_date);

-- Note: The original timestamp columns (trip_time, appointment_time, etc.) are kept for backward compatibility
-- You can drop them later after ensuring all code is updated to use the new structure 