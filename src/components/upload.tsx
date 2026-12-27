import { uploadResume } from "@/app/actions";
import { FILE_TOO_LARGE, MAX_FILE } from "@/lib/resume/types";
import { ActionForm, FileField } from "./forms";

/** Adds a resume, or replaces the file of the one given. */
export function Upload({ profileId = null, submit }: { profileId?: string | null; submit: string }) {
  return (
    <ActionForm action={uploadResume.bind(null, profileId)} submit={submit} busy="Uploading" quiet={submit !== "Read my resume"}>
      <FileField label="Resume file" name="file" required maxBytes={MAX_FILE} tooLarge={FILE_TOO_LARGE}
        accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        help="Word (.docx) or PDF, up to 5 MB. Only Word files can keep their original layout." />
    </ActionForm>
  );
}
