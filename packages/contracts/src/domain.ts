import { z } from "zod";
import { contactDetailsSchema } from "./contacts.js";

export interface AnalysisStatus {
  available: boolean;
  message: string;
  alive?: boolean;
  broker_connected?: boolean | null;
  model_ready?: boolean;
  busy?: boolean;
}

export const normalizeName = (value: string) =>
  value.normalize("NFKC").replace(/\s+/gu, " ").trim();
export const identityKey = (value: string) =>
  normalizeName(value).toLocaleLowerCase("ru").replace(/ё/gu, "е");
export function normalizePhone(value: string) {
  let digits = value.replace(/[^0-9]/g, "");
  if (!value.trim().startsWith("+") && digits.length === 10) digits = "7" + digits;
  if (!value.trim().startsWith("+") && digits.length === 11 && digits[0] === "8") digits = "7" + digits.slice(1);
  return digits ? "+" + digits : "";
}
const name = z
  .string()
  .transform(normalizeName)
  .pipe(
    z
      .string()
      .min(2)
      .max(100)
      .regex(/^[\p{L}][\p{L}\s'-]*$/u, "Используйте буквы, пробел или дефис"),
  );
export const personSchema = z.object({
  phone: z
    .string()
    .transform(normalizePhone)
    .pipe(z.string().regex(/^\+[1-9]\d{7,14}$/, "Проверьте номер телефона")
      .refine(value => !value.startsWith("+7") || value.length === 12, "Номер +7 должен содержать 11 цифр")),
  last_name: name,
  first_name: name,
  middle_name: z
    .string()
    .transform(normalizeName)
    .pipe(z.union([z.literal(""), name]))
    .default(""),
});
const optionalExtractedName = z.preprocess(
  value => typeof value === "string" ? normalizeName(value) || null : value,
  z.string().max(100).regex(/^[^\x00-\x1f]*$/u).nullish().transform(value => value ?? null),
);
export const extractedPersonSchema = z.object({
  last_name: optionalExtractedName, first_name: optionalExtractedName, middle_name: optionalExtractedName,
  phone: z.preprocess(value => typeof value === "string" && !value.trim() ? null : value,
    personSchema.shape.phone.nullish().transform(value => value ?? null)),
});
export type ExtractedPerson = z.infer<typeof extractedPersonSchema>;
function nameSupportedByQuote(actual: string, quote: string) {
  const words = (value: string) => value.split(/[^\p{L}'-]+/u).filter(Boolean).map(identityKey);
  const expected = words(actual), source = words(quote);
  return expected.length > 0 && source.some((_, index) =>
    expected.every((word, offset) => source[index + offset] === word));
}
export const contactsResponseSchema = z.object({ candidate: extractedPersonSchema, contact_details: contactDetailsSchema })
  .superRefine((value, ctx) => {
    for (const field of ["last_name", "first_name", "middle_name", "phone"] as const) {
      if (Boolean(value.candidate[field]) !== Boolean(value.contact_details.fields[field]))
        ctx.addIssue({ code: "custom", message: "Контакт должен иметь источник.", path: ["candidate", field] });
      const actual = value.candidate[field], quote = value.contact_details.fields[field]?.quote;
      if (actual && quote) {
        const supported = field === "phone"
          ? /^\+7\d{10}$/.test(actual) && [actual.slice(1), "8" + actual.slice(2)].some(digits => quote.replace(/\D/g, "").includes(digits))
          : nameSupportedByQuote(actual, quote);
        if (!supported) ctx.addIssue({ code: "custom", message: "Значение отсутствует в цитате.", path: ["candidate", field] });
      }
    }
    if (value.contact_details.text_status === "no_text" && Object.values(value.candidate).some(Boolean))
      ctx.addIssue({ code: "custom", message: "В пустом тексте не может быть контактов." });
    const hasName = Boolean(value.candidate.last_name && value.candidate.first_name);
    if ((value.contact_details.name_status === "extracted") !== hasName ||
        (!hasName && [value.candidate.last_name, value.candidate.first_name, value.candidate.middle_name].some(Boolean)))
      ctx.addIssue({ code: "custom", message: "Статус ФИО противоречит найденным полям." });
    if ((value.contact_details.phone_status === "extracted") !== Boolean(value.candidate.phone))
      ctx.addIssue({ code: "custom", message: "Статус телефона противоречит найденному номеру." });
  });
export const ratingSchema = z.object({
  id: z.uuid(),
  score: z.number().min(0).max(100),
  matched_keywords: z.array(z.string()).optional(),
  triggered_stop_factors: z.array(z.string()).optional(),
  details: z.unknown().optional(),
  explanation: z.string().optional(),
});
export const rankResponseSchema = z.object({
  analysis_duration_ms: z.number().int().min(0).max(2147483647).optional(),
  candidate: extractedPersonSchema.optional(),
  contact_details: contactDetailsSchema.optional(),
  clusters: z.array(
    z.object({ id: z.uuid(), profiles: z.array(ratingSchema) }),
  ),
}).superRefine((value, ctx) => {
  if (value.contact_details && !contactsResponseSchema.safeParse(value).success)
    ctx.addIssue({ code: "custom", message: "Контакты не подтверждены корректным источником." });
});
