import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { contentAiService, type ContentAiCircularOption, type ContentAiCircularOptions } from '@/services/content-ai.service';

export const AI_CIRCULARS_KEY = ['content-ai', 'circulars'] as const;

/** DigiTalent staff keep their pick in the browser (they have no company to save it for). */
const PICK_KEY = 'dt-ai-circular';

function readPick(): string | null {
  try {
    return window.localStorage.getItem(PICK_KEY);
  } catch {
    return null;
  }
}

function writePick(id: string | null) {
  try {
    if (id) window.localStorage.setItem(PICK_KEY, id);
    else window.localStorage.removeItem(PICK_KEY);
  } catch {
    /* private mode: the pick lasts for the page only */
  }
}

/**
 * The circular the builder's AI scans with (schema v3.14). A company: the choice saved on the server for every course
 * and every R&D account (changed by whoever edits the company's courses); nothing is sent with each request, the
 * server uses the saved choice. DigiTalent staff: a pick kept in this browser (drafts included, to try a circular before
 * publishing it), sent with each request. `null` = follow the default circular.
 */
export function useAiCircular() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: AI_CIRCULARS_KEY, queryFn: contentAiService.circulars, staleTime: 60_000 });
  const [pick, setPick] = useState<string | null>(readPick);
  const choose = useMutation({
    mutationFn: (id: string | null) => contentAiService.chooseCircular(id),
    onSuccess: (next) => queryClient.setQueryData<ContentAiCircularOptions>(AI_CIRCULARS_KEY, next),
  });

  const options = query.data;
  const listed = (id: string | null | undefined) => (id ? options?.items.find((i) => i.id === id) ?? null : null);
  const chosenId = !options ? null
    : options.company ? (options.chosenUnavailable ? null : options.chosenId)
      : (listed(pick) ? pick : null);
  const defaultOption = listed(options?.defaultId);
  const effective: ContentAiCircularOption | null = listed(chosenId) ?? defaultOption;

  return {
    options,
    isLoading: query.isPending,
    error: query.error,
    /** The circular chosen, or null when following the default. */
    chosenId,
    defaultOption,
    /** What the next suggestion or check uses. */
    effective,
    /** Sent with each request: staff send their pick; a company sends nothing (the server reads its saved choice). */
    requestId: options && !options.company ? chosenId : undefined,
    canChoose: options ? (!options.company || options.canChoose) : false,
    saving: choose.isPending,
    select: async (id: string | null) => {
      if (!options) return;
      if (options.company) {
        await choose.mutateAsync(id);
      } else {
        writePick(id);
        setPick(id);
      }
    },
  };
}

export type AiCircular = ReturnType<typeof useAiCircular>;
