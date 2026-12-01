import { ExternalLink } from "../bits";

// The one-time Apple setup, shown in Atlas Radio settings while the site has no Apple Music key.
// docs/atlas-radio.md has the same steps with more detail.
export function SetupSteps() {
  return (
    <section className="radio-setup">
      <div className="eyebrow">Set up Apple Music (one time)</div>
      <ol>
        <li>Join the Apple Developer Program if you haven't (needed for any MusicKit key): <ExternalLink href="https://developer.apple.com/programs/enroll/">developer.apple.com/programs/enroll</ExternalLink></li>
        <li>Create a Media ID with MusicKit turned on: <ExternalLink href="https://developer.apple.com/account/resources/identifiers/add/mediaId">Identifiers › Media IDs</ExternalLink></li>
        <li>Create a private key with Media Services (MusicKit) for that Media ID and download the .p8 file (Apple lets you download it once): <ExternalLink href="https://developer.apple.com/account/resources/authkeys/add">Keys › Create a key</ExternalLink></li>
        <li>Note your Team ID (top right of <ExternalLink href="https://developer.apple.com/account">your developer account</ExternalLink>) and the key's Key ID.</li>
        <li>Add three secrets to the Atlas site: APPLE_MUSIC_TEAM_ID, APPLE_MUSIC_KEY_ID and APPLE_MUSIC_PRIVATE_KEY (paste the whole .p8 file), in <ExternalLink href="https://dash.cloudflare.com/2ff911bc5c9acdcb7f6088b9a25f002f/pages/view/ai-ops-atlas/settings/production">Cloudflare › ai-ops-atlas › Settings › Variables and Secrets</ExternalLink>. Use "Encrypt" for the key.</li>
        <li>Redeploy the site, open Atlas Radio on the web page and press Connect Apple Music.</li>
      </ol>
      <small className="muted">The private key stays a server secret. Atlas only ever sends the page a signed token that expires after 12 hours.</small>
    </section>
  );
}
