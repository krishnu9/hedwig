import { uploadResume } from "@/app/actions";
import { ActionForm } from "./forms";

/** Adds a resume, or replaces the file of the one given. */
export function Upload({ profileId = null, submit }: { profileId?: string | null; submit: string }) {
  return (
    <ActionForm action={uploadResume.bind(null, profileId)} submit={submit} busy="Uploading" quiet={submit !== "Read my resume"}>
      <div className="field">
        <label htmlFor="file">Resume file</label>
        <input className="input" id="file" name="file" type="file" required accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" />
        <span className="quiet">Word (.docx) or PDF, up to 5 MB. Only Word files can keep their original layout.</span>
      </div>
    </ActionForm>
  );
}
