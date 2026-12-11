import table from "./insurance-rates.json" with { type: "json" };

type Sex = "male" | "female";
type AgeRates = Partial<Record<number, (number | null)[]>>;
type TermRates = Record<number, number>;
export type QuoteInput = { amount: number; months: number; age: number; sex: Sex };
export type Quote = { id: string; insurer: string; coverage: string; premium: number | null; note?: string };

const accident = "Несчастные случаи";
const full = "Несчастные случаи и болезни";
const moneyRound = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
export const commission = (premium: number, rate: number) => moneyRound(premium * rate / 100);
export const example: QuoteInput = { amount: 8640300, months: 16, age: 43, sex: "female" };

export function calculate(input: QuoteInput): Quote[] {
  const { amount, months, age, sex } = input;
  const sexIndex = sex === "male" ? 0 : 1;
  const ageRate = (rates: AgeRates, years = age) => rates[years]?.[sexIndex] ?? NaN;
  const termRate = (rates: TermRates, term: number) => rates[term] ?? NaN;
  const annual = (rate: number, short: TermRates) => rate * (months <= 12 ? termRate(short, months) : months / 12);
  const vskPremium = (rate: number) => amount * Math.round(annual(rate, table.vskShort) * 1000 + 1e-9) / 100000;

  function quote(id: string, insurer: string, coverage: string, min: number, max: number, premium: number, individual = false): Quote {
    const note = age < min ? `Доступно с ${min} лет` :
      age > max ? (individual ? "Индивидуальное согласование" : `Доступно до ${max} лет включительно`) :
      !Number.isFinite(premium) || premium <= 0 ? "Требуется уточнить тариф" : undefined;
    return { id, insurer, coverage, premium: note ? null : moneyRound(premium), note };
  }

  const vskBand = table.vsk[Math.ceil(months / 12) - 1];
  const rgsRate = ageRate(table.rosgos);
  // The source calculator has a tariff coefficient for 12 months and uses the
  // initial-age rate for each covered year. Review terms beyond its 36-month guidance.
  const rgsMultiplier = months === 12 ? 1 : months > 12 && months <= 36
    ? Math.floor((months - 1) / 12) + termRate(table.rosgosTerm, months) : NaN;
  let alfaFull = annual(ageRate(table.alfa), table.alfaShort);
  if (months > 16) {
    const years = Math.floor(months / 12);
    const remainder = months % 12;
    alfaFull = 0;
    for (let i = 0; i < years; i++) alfaFull += ageRate(table.alfa, age + i);
    if (remainder) alfaFull += ageRate(table.alfa, age + years) * remainder / 12;
  }

  return [
    quote("yugoria-full", "Югория", full, 18, 65, Math.ceil(amount * annual(ageRate(table.yugoria), table.yugoriaShort))),
    quote("yugoria-accident", "Югория", accident, 18, 65, Math.ceil(amount * annual(.00422, table.yugoriaShort))),
    quote("rgs", "Росгосстрах", accident, 21, 55, amount * rgsRate * rgsMultiplier / 100, true),
    quote("vsk-full", "ВСК", full, 18, 65, vskPremium(vskBand ? ageRate(vskBand) : NaN), true),
    quote("vsk-accident", "ВСК", accident, 18, 65, vskPremium(termRate(table.vskAccident, age)), true),
    quote("alfa-accident", "АльфаСтрахование", accident, 18, 65, amount * annual(table.alfaAccident, table.alfaShort) / 100),
    quote("alfa-full", "АльфаСтрахование", full, 18, 65, amount * alfaFull / 100),
  ];
}
