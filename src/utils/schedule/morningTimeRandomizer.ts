/**
 * Picks a randomized Moscow morning time (06:00–12:00 inclusive)
 * to distribute default scenario/post triggers instead of clustering everyone at 10:00.
 */
export function pickRandomMorningTimeMsk(): string {
  const startMinutes = 6 * 60; // 06:00
  const endMinutes = 12 * 60; // 12:00
  const span = endMinutes - startMinutes + 1;
  const totalMinutes = startMinutes + Math.floor(Math.random() * span);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}
