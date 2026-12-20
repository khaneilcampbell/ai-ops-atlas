# Runbooks: khaneilcampbell.com

Repository: [khaneilcampbell/khaneilcampbell.com](https://github.com/khaneilcampbell/khaneilcampbell.com). Static pages served by GitHub Pages from `main`.

## Claude Site Assistant

Claude Code sessions that open pull requests; there is no code to run.

- **Run it:** ask for a change in a Claude Code session on this repository. It works on a branch and opens a pull request.
- **Check before merging:** Site CI and Security Check are green, and the change looks right on the pull request.
- **Undo it:** revert the merged pull request on GitHub.
- **Stop it:** don't start a session, or remove Claude's access to the repository at https://github.com/settings/installations.

## Site Audit

`scripts/site_audit.py`. Checks `_headers`, accessibility basics, internal links and credential-shaped strings.

- **Run it:** `python scripts/site_audit.py .` from the repository root (Python 3, no packages needed).
- **When it fails:** each finding names the file and the problem; a non-zero exit means at least one must be fixed. CI runs the same command.

## Security Check Workflow

`.github/workflows/security-check.yml`. Checks every root `*.html` page for a CSP meta tag, a referrer policy, `rel="noopener noreferrer"` on `target="_blank"` links and no `http://` resources, and that `_headers` lists the required headers. Inline event handlers only warn.

- **When it fails:** the failing step names the page. Run `bash scripts/security-check.sh` locally for the same checks.
- **Stop it:** disable the workflow in Actions.

## Site CI

`.github/workflows/site-ci.yml`.

- **When it fails:** reproduce with `pip install ruff && ruff check --select F scripts && python scripts/site_audit.py .`.
- **Site bundle:** run the workflow by hand with **bundle** ticked to download a zip of the site and `site-inventory.json`.
- **Stop it:** disable the workflow in Actions.

## Career Execution Agent

n8n workflow [Zd379gPsiCcBQfwo](https://khancam15.app.n8n.cloud/workflow/Zd379gPsiCcBQfwo), published by Khaneil 2026-11-19. It drafts a tailored resume, cover letter and recruiter message from a job link and emails them to Khaneil; it never applies or messages anyone. The same files (resume and cover letter as Word and PDF) and an application-notes Markdown file are also filed in the Atlas Output Library under agent `career-execution`, one history per company and role (nodes Build Library Files and Send to Output Library; a Library problem never fails the run).

**Uploaded resume (2026-12-15).** The Atlas start form asks "Resume to tailor": My saved resume (default) or Upload a different one. Atlas reads a PDF or Word file on the device and sends only its text (`resume_source: upload`, `resume_text` up to 12,000 characters; under 300 characters is refused). In n8n, Verify Atlas Start passes it on, Add Uploaded Resume adds it to the Opus prompt as a wording and priority guide (never a fact source), and Add Upload Notes puts a box in the review email listing claims from the upload that are not confirmed facts. The Word and PDF layout still comes from the saved resume in Check Citations, so a job, date or section only in the upload does not appear. The n8n hosted form has no upload; only Atlas starts can send one.

- **Run it:** the job form, or Start from the Atlas Task Center.
- **When it fails:** n8n emails Khaneil; open the failed execution in n8n. A spend-cap stop means the $3 monthly cap was reached. "Expected ',' or ']' after array element in JSON" from Check Citations means the Opus draft ran out of tokens (stop_reason max_tokens): raise maxTokens on Draft Tailored Resume (32,000 since 2026-12-15; Opus spends much of it thinking) and the cap reserve in Check Input and Cap with it.
- **Stop it:** unpublish (or never publish) the workflow in n8n.
