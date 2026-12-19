-- HLD 6.11 "Clearing all data": the account's rev when its data was last cleared, 0 if never.
-- Devices that know an older value drop their copy, so a clear needs no tombstones.
ALTER TABLE users ADD COLUMN cleared_rev INTEGER NOT NULL DEFAULT 0;
