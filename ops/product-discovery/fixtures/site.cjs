// A small copy of the public benjaire.com pages, taken from the site's own source (benjaire.com
// repository, site/src/pages, commit 5645746 of 2026-10-17). Only the parts the engine reads are
// kept. The live site may have changed since; the n8n run always reads the live pages.

const NOW = Date.parse('2026-11-29T15:00:00Z');
const page = (title, description, body, ld) => `<!doctype html><html><head><title>${title}</title><meta name="description" content="${description}">${ld ? `<script type="application/ld+json">${JSON.stringify(ld)}</script>` : ''}<style>.x{}</style><script>var tracking = 1;</script></head><body>${body}</body></html>`;

const home = page(
  'Benjaire | Brands for the modern era',
  'Benjaire is a New York company developing consumer brands and digital solutions that combine technology, design, and business innovation.',
  `<h1>Building brands. <span>Powering businesses.</span></h1>
  <p>Benjaire is a New York company developing consumer brands and digital solutions that combine technology, design, and business innovation. It operates two business pillars, Digital Solutions and Consumer Brands, under one identity.</p>
  <a class="btn" href="/digital">Explore Digital Solutions →</a><a href="/contact">Contact us</a>
  <h2>Smarter systems. Better business.</h2><h3>Every inquiry, answered on time.</h3><p>Benjaire Flow helps small firms and owners reply to every website inquiry on time.</p>
  <h3>Consumer technology</h3><p>Accessories and devices that fit seamlessly into everyday life.</p>
  <h3>Digital</h3><p>Online products and experiences designed for how people live and work today.</p>
  <h3>Lifestyle</h3><p>Products and brands that bring modern design to the everyday.</p>
  <p>Write to us at contact@benjaire.com or call +1 (212) 555-0100 for anything else at all.</p>`,
);

const digital = page(
  'Digital Solutions | Benjaire',
  'Business automation, AI integration and workflow optimization for professional service firms.',
  `<h1>Digital Solutions.</h1>
  <h3>Disconnected business applications</h3><p>Inquiries, CRM, calendar and project tools that don't share information, so details are copied by hand.</p>
  <h3>Manual client onboarding</h3><p>Welcome emails, documents and setup steps assembled from scratch for every new client.</p>
  <h3>Limited operational visibility</h3><p>No clear view of where each inquiry or client stands for owners and their teams.</p>
  <h3>CRM workflows</h3><p>New contacts and their context kept current in the CRM your firm already uses.</p>
  <a class="btn" href="/contact?category=digital">Book a discovery call</a>`,
);

const flowLd = { '@context': 'https://schema.org', '@type': 'Product', name: 'Benjaire Flow', description: 'Benjaire Flow is an n8n workflow kit that sorts website inquiries with Claude, alerts you with one tap status buttons and reminds you before leads go cold.', category: 'Business automation software template', offers: [{ '@type': 'Offer', name: 'Starter', price: '79', priceCurrency: 'USD' }, { '@type': 'Offer', name: 'Professional', price: '199', priceCurrency: 'USD' }, { '@type': 'Offer', name: 'Done for you', price: '750', priceCurrency: 'USD' }] };
const FEATURES = [
  ['AI sorting with Claude', 'Each inquiry is matched to your services and tagged with urgency and budget, with a one sentence summary and a suggested reply for you to review.'],
  ['Branded acknowledgement', 'The sender gets your logo, a reference number, your real reply window and, if you like, your booking link.'],
  ['Duplicate and spam guards', 'A secret intake key, a hidden honeypot field and a duplicate check. Spam is saved but never answered.'],
  ['One tap status buttons', 'Replied, became a client or close. A confirm step stops email link scanners from pressing them, and links expire after 30 days.'],
  ['Automatic onboarding email', 'The first time you mark a win, the new client gets your welcome email with the documents to send and a kickoff booking link.'],
  ['Reply reminders', 'Weekdays at 9am, 1pm and 5pm, any inquiry past your reply target gets one reminder with the same buttons.'],
  ['Monday digest', 'New inquiries, wins, losses, median time to handle, who is still waiting and what people asked about.'],
  ['Error alerts', 'If a step fails you get the workflow, the step and a link to the run, with no customer data in the email.'],
  ['Data retention', 'Optional daily cleanup of records older than the number of days you choose. Off until you turn it on.'],
];
const flow = page(
  'Benjaire Flow | AI Inquiry Automation for n8n',
  flowLd.description,
  `<h1>Every inquiry, <span>answered on time.</span></h1>
  <p>Six ready to import n8n workflows. Claude sorts each website inquiry and drafts a reply for you to review.</p>
  <a class="btn primary" href="#pricing">Get Benjaire Flow →</a>
  <h2>What it actually does.</h2>
  <p>Every item below is built and tested. Flow never sends AI written replies to prospects, doesn't read your inbox and doesn't sync with a CRM.</p>
  <ul class="rows">${FEATURES.map(([n, t]) => `<li class="row"><div><p class="mono">Flow</p><h3>${n}</h3></div><p>${t}</p></li>`).join('')}</ul>
  <h3>Can I install it for my clients?</h3><p>Starter and Professional cover one business. Agencies that install Flow for clients need an agency license. Contact us for terms.</p>`,
  flowLd,
);

const brands = page(
  'Brands | Benjaire',
  "Benjaire's consumer brands, now in research and development across consumer technology, accessories, lifestyle products and ecommerce.",
  `<h1>Consumer Brands.</h1><p>Developing consumer brands through technology, design, and thoughtful product innovation, with first brands in consumer technology accessories and lifestyle products.</p>
  <h3>Consumer technology</h3><h3>Lifestyle</h3><h3>Ecommerce</h3>`,
);

const PAGES = { '/': home, '/digital': digital, '/digital/flow': flow, '/brands': brands };
const ok = (body) => ({ statusCode: 200, body });

const SITEMAP = `<?xml version="1.0"?><urlset>
<url><loc>https://benjaire.com/</loc></url><url><loc>https://benjaire.com/digital</loc></url>
<url><loc>https://benjaire.com/digital/flow</loc></url><url><loc>https://benjaire.com/digital/flow-thanks</loc></url>
<url><loc>https://benjaire.com/brands</loc></url><url><loc>https://benjaire.com/drafts/secret</loc></url>
<url><loc>https://evil.example.com/</loc></url><url><loc>https://benjaire.com/media/deck.pdf</loc></url>
</urlset>`;
const ROBOTS = 'User-agent: *\nDisallow: /drafts/\nAllow: /\nSitemap: https://benjaire.com/sitemap.xml\n';

/** The answers the n8n HTTP nodes would collect for one run. */
function answers(over = {}) {
  return {
    site: 'https://benjaire.com',
    runId: 'n8n-900',
    nowMs: NOW,
    robots: ok(ROBOTS),
    sitemap: ok(SITEMAP),
    pages: Object.entries(PAGES).map(([path, html]) => ({ url: 'https://benjaire.com' + path, res: ok(html), retrievedAt: '2026-11-29T15:00:00.000Z' })),
    research: [],
    ...over,
  };
}

module.exports = { NOW, PAGES, SITEMAP, ROBOTS, answers };
