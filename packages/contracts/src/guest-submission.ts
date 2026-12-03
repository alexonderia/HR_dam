import { compileRatingCriteria } from "./evidence.js";
import { guestCriteriaSchema } from "./processing.js";

export const missingGuestCriteriaMessage = "Добавьте хотя бы одно обязательное требование: к образованию, опыту, навыкам или в комментарии. Одних стоп-факторов и желательных условий недостаточно.";

// Validate new submissions without changing historical reports with no score.
export const guestSubmissionCriteriaSchema = guestCriteriaSchema.refine(
  profile => compileRatingCriteria(profile).some(criterion => !criterion.optional),
  { message: missingGuestCriteriaMessage },
);
