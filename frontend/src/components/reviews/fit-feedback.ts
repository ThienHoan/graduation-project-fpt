export type FitFeedbackKey = "tight" | "true_to_size" | "loose";

export const FIT_LABELS: Record<FitFeedbackKey, { label: string; badgeClass: string }> = {
  true_to_size: {
    label: "Vừa vặn chuẩn size",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  tight: {
    label: "Hơi chật",
    badgeClass: "bg-amber-50 text-amber-700 border-amber-200",
  },
  loose: {
    label: "Hơi rộng",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
  },
};

const FIT_TAG_REGEX = /^\[FIT:(tight|true_to_size|loose)\]\s*([\s\S]*)$/;

/**
 * Chuẩn hóa nội dung comment & nhãn độ vừa vặn (xử lý cả trường hợp backend chưa tách [FIT:...]).
 */
export function parseReviewFitFeedback(
  rawComment?: string | null,
  explicitFit?: FitFeedbackKey | null,
): { cleanComment: string | null; fitFeedback: FitFeedbackKey | null } {
  if (!rawComment) {
    return { cleanComment: null, fitFeedback: explicitFit ?? null };
  }

  const match = rawComment.match(FIT_TAG_REGEX);
  if (match) {
    return {
      fitFeedback: explicitFit ?? (match[1] as FitFeedbackKey),
      cleanComment: match[2].trim() || null,
    };
  }

  return {
    cleanComment: rawComment.trim() || null,
    fitFeedback: explicitFit ?? null,
  };
}

