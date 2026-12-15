import { z } from "zod";
import type { UseFormReturn } from "react-hook-form";

import {
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PRINT_RESOURCE_TYPES } from "@/lib/lr";

/**
 * Shared zod shape for the submission-detail fields. Spread it into each
 * submission form's schema so validation and types stay identical across the
 * viewer submission, admin logging and edit/resubmit dialogs.
 */
export const submissionDetailsShape = {
  description: z
    .string()
    .trim()
    .min(1, "Enter a brief description of the resource."),
  learningCompetency: z
    .string()
    .trim()
    .min(1, "Enter the learning competency."),
  melc: z.string().trim(),
  numberOfPages: z.string().trim(),
  duration: z.string().trim(),
  resourceLink: z
    .string()
    .trim()
    .min(1, "Paste the link to the learning resource.")
    .url("Enter a valid URL, including https://"),
  supportingDocsLink: z
    .string()
    .trim()
    .min(1, "Paste the link to the supporting documents.")
    .url("Enter a valid URL, including https://"),
};

export interface SubmissionDetailsValues {
  description: string;
  learningCompetency: string;
  melc: string;
  numberOfPages: string;
  duration: string;
  resourceLink: string;
  supportingDocsLink: string;
}

interface SubmissionDetailsFieldsProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- accepts any form whose schema spreads submissionDetailsShape
  form: UseFormReturn<any>;
}

/**
 * The seven submission-detail fields: LR Description, Learning Competency,
 * MELC (optional), Number of Pages (print materials, optional), Duration
 * (video lessons, optional), and the resource / supporting-document links.
 */
export function SubmissionDetailsFields({ form }: SubmissionDetailsFieldsProps) {
  const control = form.control;
  const resourceType: string = form.watch("resourceType");
  const isPrint = (PRINT_RESOURCE_TYPES as string[]).includes(resourceType);
  const isVideo = resourceType === "Video Lesson";

  return (
    <>
      <FormField
        control={control}
        name="description"
        render={({ field }) => (
          <FormItem>
            <FormLabel>LR Description</FormLabel>
            <FormControl>
              <Textarea
                placeholder="Briefly describe what this resource contains and how it is used."
                rows={3}
                {...field}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={control}
        name="learningCompetency"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Learning Competency</FormLabel>
            <FormControl>
              <Textarea
                placeholder="e.g. Solves routine and non-routine problems involving fractions."
                rows={2}
                {...field}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={control}
        name="melc"
        render={({ field }) => (
          <FormItem>
            <FormLabel>
              MELC <span className="text-muted-foreground font-normal">(Optional)</span>
            </FormLabel>
            <FormControl>
              <Input placeholder="e.g. MELC code or title" {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      {(isPrint || isVideo) && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {isPrint && (
            <FormField
              control={control}
              name="numberOfPages"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Number of Pages{" "}
                    <span className="text-muted-foreground font-normal">
                      (For Print Materials — Optional)
                    </span>
                  </FormLabel>
                  <FormControl>
                    <Input type="number" min={1} placeholder="e.g. 25" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}
          {isVideo && (
            <FormField
              control={control}
              name="duration"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Duration{" "}
                    <span className="text-muted-foreground font-normal">(For Video — Optional)</span>
                  </FormLabel>
                  <FormControl>
                    <Input placeholder="e.g. 15 minutes" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}
        </div>
      )}

      <FormField
        control={control}
        name="resourceLink"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Link for Learning Resource</FormLabel>
            <FormControl>
              <Input
                type="url"
                placeholder="https://drive.google.com/…"
                {...field}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={control}
        name="supportingDocsLink"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Link for Supporting Documents</FormLabel>
            <FormControl>
              <Input
                type="url"
                placeholder="https://drive.google.com/…"
                {...field}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
    </>
  );
}
