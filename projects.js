/* ------------------------------------------------------------------
   OUR WORK  -  edit this list to change the case studies and concept
   gallery on the home page. Save, and the page updates on its own.

   Real client projects (shown as full case studies)
     name         Project name (required)
     url          Live site address. Adds a "Visit live site" link.
     image        Screenshot, e.g. "images/work/smith.jpg" (2880 x 1800 is
                  ideal). Make one with:  npm run shot -- <url> <file-name>
     industry     Short label, e.g. "Catering - West Marin, CA"
     description  One or two short sentences (the headline of the case study).
     brief        What the client needed, in a sentence or two.
     built        A few short bullet points describing what we delivered.
     tags         Short labels, e.g. ["Local business", "Booking"]
     scores       Google Lighthouse scores (0-100) for the live site, mobile.
                  Re-measure with:  npm run scores -- <url>
                  Leave out "scores" entirely if you haven't measured them.
     testimonial  Optional: { quote: "...", name: "Jane Smith", role: "Owner" }
                  Only use real quotes from the client.

   Concepts (shown in the "Creative range" gallery)
     concept      true
     link         Concept page, e.g. "concepts/winery.html"
     palette      A few hex colors from the design
     fonts        The type pairing, e.g. "Cormorant Garamond + Jost"
------------------------------------------------------------------ */

window.PROJECTS = [

  /* ---- REAL CLIENT PROJECTS (top of the list) ---- */

  {
    name: "Indian Peach Catering",
    url: "https://indian-peach.vercel.app/",
    image: "images/work/indian-peach.jpg",
    industry: "Catering \u00b7 West Marin, CA",
    description: "A warm, photo-led home for a Bay Area caterer serving West Marin since 1989, built to turn event dreams into inquiries.",
    brief: "A decades-old local favorite needed a site that felt as fresh and seasonal as its food, and made it effortless to start planning an event.",
    built: [
      "Landscape-led design that puts the West Marin setting front and center",
      "Story of local sourcing, from Tomales Bay oysters to Point Reyes bread",
      "Guided event inquiry form plus one-tap calling",
      "Photo gallery that sells the experience before the first call"
    ],
    tags: ["Catering", "Custom design", "Event inquiry form"],
    scores: { performance: 98, accessibility: 96, bestPractices: 96, seo: 100, measured: "Dec 2026" }
  },
  {
    name: "Absolute Surface Group & Restoration",
    url: "https://www.asgres.com/",
    image: "images/work/asgres.jpg",
    industry: "Restoration \u00b7 SF Bay Area",
    description: "A bold, trust-first site for a 24/7 Bay Area restoration company, built so emergency visitors can reach a crew in one tap.",
    brief: "When water or fire damage hits, people don't browse. They needed a site that builds trust in seconds and gets a stressed visitor on the phone fast.",
    built: [
      "Emergency-first layout with call or text always one tap away",
      "Trust signals up front: certifications, reviews, guarantees",
      "Clear service breakdown for water, fire, mold, and cleaning",
      "Estimate request flow and FAQ that answers objections early"
    ],
    tags: ["Home services", "Lead generation", "Emergency response"]
  },

  /* ---- CONCEPTS: examples of what we could build (source in /concepts) ---- */

  {
    name: "Silverleaf Estate Winery",
    concept: true,
    link: "concepts/winery.html",
    image: "images/work/concept-winery.jpg",
    description: "A rich, atmospheric estate site that sells the tasting-room experience and fills reservations.",
    tags: ["Winery", "Tasting reservations"],
    palette: ["#2a0f1a", "#7b2a3d", "#c9a45c", "#f4ead8"],
    fonts: "Cormorant Garamond + Jost"
  },
  {
    name: "Saltline Clothing Co.",
    concept: true,
    link: "concepts/clothing.html",
    image: "images/work/concept-clothing.jpg",
    description: "An editorial storefront for an independent clothing label, built to make every new drop easy to shop.",
    tags: ["Clothing brand", "Online store"],
    palette: ["#1c1a17", "#b5553a", "#5b6145", "#f3ede3"],
    fonts: "Syne + DM Sans"
  },
  {
    name: "Ridgeline Private Tours",
    concept: true,
    link: "concepts/tours.html",
    image: "images/work/concept-tours.jpg",
    description: "A booking-first site for a private tour and chauffeur company, built to turn trip ideas into quote requests.",
    tags: ["Luxury tours", "Quote requests"],
    palette: ["#0d1519", "#a9b4b3", "#d8b97a", "#eef0ea"],
    fonts: "Playfair Display + Manrope"
  },
  {
    name: "Fernhill Wine Club",
    concept: true,
    link: "concepts/club.html",
    image: "images/work/concept-club.jpg",
    description: "A clean direct-to-consumer storefront built to turn tasting-room visitors into recurring club members.",
    tags: ["Direct-to-consumer", "Wine club"],
    palette: ["#2b2125", "#c25b6b", "#5c7a5f", "#f6e4de"],
    fonts: "Fraunces + Figtree"
  },
  {
    name: "Pacific Crest Wine Exports",
    concept: true,
    link: "concepts/export.html",
    image: "images/work/concept-export.jpg",
    description: "A credible B2B site that connects West Coast wineries with overseas importers and captures export quote requests.",
    tags: ["Wine export", "B2B lead generation"],
    palette: ["#0d2238", "#8e1f3d", "#c8a15a", "#e8eff6"],
    fonts: "Newsreader + Manrope"
  }

];
