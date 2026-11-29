/* ヘルプ（ほかの店などから応援に来る人）の印。1=ヘルプ。シフト表では通常の人の下に分けて出す */
ALTER TABLE staff ADD COLUMN is_help INTEGER NOT NULL DEFAULT 0;
