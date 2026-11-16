const nf = new Intl.NumberFormat("ar-SA");
export const num = (n: number) => nf.format(n);

export function date(d: string | Date, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", year: "numeric" }) {
  return new Intl.DateTimeFormat("ar-SA-u-ca-gregory", opts).format(new Date(d));
}

export function relative(d: string | Date) {
  const diff = (new Date(d).getTime() - Date.now()) / 1000;
  const rtf = new Intl.RelativeTimeFormat("ar", { numeric: "auto" });
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(Math.round(diff), "second");
  if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour");
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), "day");
  return date(d);
}

export function monthLabel(m: string) {
  const [y, mo] = m.split("-").map(Number);
  return new Intl.DateTimeFormat("ar-SA-u-ca-gregory", { month: "long", year: "numeric" }).format(new Date(y, mo - 1, 1));
}

export const minutes = (n: number) => (n === 60 ? "ساعة" : `${num(n)} دقيقة`);

export function years(n: number) {
  if (n === 1) return "سنة";
  if (n === 2) return "سنتان";
  if (n >= 3 && n <= 10) return `${num(n)} سنوات`;
  return `${num(n)} سنة`;
}
