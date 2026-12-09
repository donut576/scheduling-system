UPDATE user_licenses SET expires_on = current_date + 10
WHERE user_id = (SELECT id FROM users WHERE employee_no='TPM03')
  AND license_id = (SELECT id FROM licenses WHERE code='FIRE_ANT');