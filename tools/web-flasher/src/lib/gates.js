// The decisions taken before something is written to a device, kept free of the page so
// they can be tested: whether a backup is made, what the confirmation says, whether the
// confirmed plan is still the plan, and whether an NVS partition may be rewritten.

/**
 * True while a backup saved in this session still shows what is in flash: nothing has been
 * written or erased since. `at` is the session's change count when the backup was saved.
 */
export function backupCurrent({ saved, at, changes }) {
  return !!saved && at === changes;
}

/**
 * What "Back up full flash first" leads to for this chip.
 * @param {{wanted: boolean, alreadyBackedUp: boolean, canRead: boolean, flashSizeBytes: number|null}} o
 * @returns {{backup: boolean, reason: string}} `reason` says why a wanted backup cannot be made
 */
export function backupPlan({ wanted, alreadyBackedUp, canRead, flashSizeBytes }) {
  if (!wanted || alreadyBackedUp) return { backup: false, reason: '' };
  if (!canRead) return { backup: false, reason: 'this chip cannot be read back (no stub loader, or secure download mode)' };
  if (!flashSizeBytes) return { backup: false, reason: 'the flash size was not detected' };
  return { backup: true, reason: '' };
}

/**
 * Text of the confirmation before a write, and the word that has to be typed.
 * A wanted backup that cannot be made is always stated and always needs a typed word.
 */
export function writeConfirmation({ count, totalText, chipName, eraseFirst, blocked, noBackupReason }) {
  let text = `${totalText} in total.`;
  if (eraseFirst) text += ' The ENTIRE flash is erased first.';
  if (blocked) text += ' You are overriding blocking checks.';
  if (noBackupReason) text += ` NO BACKUP will be made: ${noBackupReason}.`;
  const word = eraseFirst ? 'ERASE' : blocked ? 'OVERRIDE' : noBackupReason ? 'NO BACKUP' : '';
  return { title: `Write ${count} file${count > 1 ? 's' : ''} to ${chipName}?`, text, word };
}

/** True when the rows on screen are no longer the rows that were checked and confirmed. */
export function planChanged(checked, now) {
  return checked.rows !== now.rows || checked.session !== now.session || now.working
    || checked.addresses.length !== now.addresses.length
    || checked.addresses.some((a, i) => a !== now.addresses[i]);
}

/**
 * Why an NVS partition is not offered for rewriting, or ''.
 * @param {{readonly?: boolean, encrypted?: boolean}} part
 * @param {{flashEncryption: boolean|null, tableWarnings: string[]}} dev
 * @param {{warnings: string[], pages: Array<{state: string, version: number|null}>}} parsed
 */
export function nvsWriteBlock(part, dev, parsed) {
  if (part.readonly) return 'Not offered: the partition is marked read-only';
  if (part.encrypted || dev.flashEncryption !== false) return 'Not offered for encrypted NVS, or when the encryption state is unknown';
  if (dev.tableWarnings.length) {
    return 'Not offered: the partition table has problems (see the warnings under it), so this partition\'s position cannot be trusted';
  }
  if (parsed.warnings.length > 0 || parsed.pages.some((pg) => pg.state === 'corrupt' || pg.state === 'unsupported')) {
    return 'Not offered: parts of this partition could not be read (see the warnings), so a rewrite would lose them';
  }
  // any page with a valid version-1 header, a page being freed included (erased pages have no version)
  if (parsed.pages.some((pg) => pg.version === 0xff)) {
    return 'Not offered: this partition is in the older NVS format (version 1). The rewrite would be in version 2, which firmware built for version 1 cannot read';
  }
  return '';
}

/**
 * Why a freshly built NVS image must not be written to `part` now, or ''.
 * `partitions` is the table the session holds at the moment of writing.
 */
export function nvsTargetProblem(part, freshLength, flashSizeBytes, partitions) {
  // an entry without these fields cannot be compared, and two missing fields would compare equal
  if (![part.type, part.subtype, part.flags].every(Number.isInteger)) {
    return 'this partition entry is incomplete; nothing was written. Open the partition again';
  }
  // every field, not only the position: a table that now marks the entry read-only or encrypted,
  // or gives it another type, is a changed table
  const same = (q) => q.name === part.name && q.offset === part.offset && q.size === part.size
    && q.type === part.type && q.subtype === part.subtype && q.flags === part.flags;
  if (!partitions.some(same)) {
    return 'the partition table changed since this editor was opened; nothing was written. Open the partition again';
  }
  if (part.offset % 0x1000 || part.size % 0x1000 || freshLength !== part.size || part.offset < 0x9000
    || (flashSizeBytes && part.offset + part.size > flashSizeBytes)) {
    return 'the partition table entry for this partition is not usable (alignment, size or bounds); nothing was written';
  }
  return '';
}

/**
 * The session to act on after a dialog has been open, or an error that says why there is none.
 * The board can be unplugged while a save or confirmation dialog is showing.
 */
export function liveSession(session) {
  if (!session) throw new Error('the bootloader session has ended (the board was unplugged or reset); nothing was sent');
  return session;
}

/**
 * The backup record after one backup attempt. An attempt that was not confirmed as saved, or
 * that belongs to a session no longer current, leaves the record as it was.
 * @param {{saved: boolean, at: number}} record
 * @param {{saved: boolean, sameSession: boolean, changes: number}} attempt
 */
export function backupRecord(record, { saved, sameSession, changes }) {
  return saved && sameSession ? { saved: true, at: changes } : record;
}
