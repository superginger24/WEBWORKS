/* ------------------------------------------------------------------
   OUR WORK  -  edit this list to change what the carousel shows.

   TO ADD A SITE: copy one block below, paste it at the TOP of the list,
   and fill in the fields. Save, and the page updates on its own.

   Fields
     name         Project name (required)
     url          Live site address. Adds a "Visit live site" link, and a
                  screenshot is generated automatically from it.
     image        Screenshot of the site, e.g. "images/work/smith.jpg".
                  Put the file in the images/work folder. Best: 2880 x 1800
                  (a 1440 x 900 screen at 2x) so it stays sharp on retina.
                  If you leave it out, a lower-quality screenshot is
                  generated automatically from "url".
     display      OPTIONAL. Text shown in the fake browser address bar.
                  Defaults to the domain from "url".
     description  One or two short sentences.
     tags         Short labels, e.g. ["Local business", "Booking"]
     accent       The glow / progress color for this slide, e.g. "#2563eb"

   EXAMPLE (remove the // to use it)

   {
     name: "Smith Plumbing",
     url: "https://smithplumbing.com",
     image: "images/work/smith-plumbing.jpg",
     description: "A fast, mobile-first site that turned searches into booked calls.",
     tags: ["Local business", "Lead generation", "Custom build"],
     accent: "#2563eb"
   },
------------------------------------------------------------------ */

window.PROJECTS = [

  /* ---- ADD YOUR REAL PROJECTS HERE (top of the list) ---- */

  {
    name: "Indian Peach Catering",
    url: "https://indian-peach.vercel.app/",
    image: "images/work/indian-peach.jpg",
    description: "A warm, photo-led home for a Bay Area catering company serving West Marin since 1989, built to turn event dreams into inquiries.",
    tags: ["Catering", "Custom design", "Event inquiry form"],
    accent: "#f08a5d"
  },
  {
    name: "Absolute Surface Group & Restoration",
    url: "https://www.asgres.com/",
    image: "images/work/asgres.jpg",
    description: "A bold, trust-first site for a 24/7 Bay Area restoration company, built so emergency visitors can reach a crew in one tap.",
    tags: ["Home services", "Lead generation", "Emergency response"],
    accent: "#f59e0b"
  },

  /* ---- CONCEPTS: examples of what we could build (source in /concepts) ---- */

  {
    name: "Silverleaf Estate Winery",
    display: "silverleafwines.com",
    image: "images/work/concept-winery.jpg",
    description: "Concept: a rich, atmospheric estate site that sells the tasting-room experience and fills reservations.",
    tags: ["Concept", "Winery", "Tasting reservations"],
    accent: "#c9a45c"
  },
  {
    name: "Pacific Crest Wine Exports",
    display: "pacificcrestexports.com",
    image: "images/work/concept-export.jpg",
    description: "Concept: a credible B2B site that connects West Coast wineries with overseas importers and captures export quote requests.",
    tags: ["Concept", "Wine export", "B2B lead generation"],
    accent: "#8e1f3d"
  },
  {
    name: "Fernhill Wine Club",
    display: "fernhillwine.com",
    image: "images/work/concept-club.jpg",
    description: "Concept: a clean direct-to-consumer storefront built to turn tasting-room visitors into recurring club members.",
    tags: ["Concept", "Direct-to-consumer", "Wine club"],
    accent: "#c25b6b"
  }

];
