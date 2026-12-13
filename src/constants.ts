import type {
  SiteConfig,
  PersonalInfo,
  Stat,
  Now,
  Education,
  Project,
  Achievement,
  SkillGroup,
  Experience,
} from "./types/content";

// --- CONFIGURATION SETTINGS ---
export const CONFIG: SiteConfig = {
  // Set this to 'true' to block right-clicks and copy-paste.
  // Set to 'false' otherwise.
  enableContentProtection: false,
};

export const PERSONAL_INFO: PersonalInfo = {
  name: "Hasnain Raza",
  // Hero copy. `title` splits on "|" into the plain part and the gradient part.
  title: "Hi, I'm|Hasnain.",
  tagline: "Aerospace × AI/ML · USC",
  bio: "I build intelligent systems — from data pipelines and model evaluation to the reliable services that ship them.",
  bioHeadline: "Lucknow native. Orbiting between code, tea, and whatever rabbit hole currently has gravitational pull.",
  bioStory: "I'm the kind of person who finds debugging weirdly satisfying and spends three hours perfecting a CSS animation that no one will notice. The way you do anything is the way you do everything, so whether I'm building ML models, brewing the perfect cup of tea in true Lucknow style, or falling into a 2 AM reel rabbit hole, I'm doing it with full attention. I oscillate between deep focus and beautiful chaos. I game, I read, I build, I scroll. But whatever I'm doing, I'm doing it right.",
  email: "razam@usc.edu",
  // The one public graduation date is Dec 2027 (EDUCATION), so availability
  // names internships only. Update both together.
  availability: "Summer 2027 internships",
  location: "Los Angeles, CA",
  socials: {
    github: "https://github.com/hasnainrazaa03",
    linkedin: "https://linkedin.com/in/hasnainraza03",
    instagram: "https://instagram.com/hasnainraza03"
  }
};

export const STATS: Stat[] = [
  { target: 1000, label: "Total Commits", suffix: "+", icon: 'git-branch' },
  { target: 10, label: "Projects Built", suffix: "+", icon: 'rocket' },
  { target: 3, label: "Years Experience", suffix: "+", icon: 'briefcase' },
  { target: 6, label: "Pro Languages", suffix: "+", icon: 'code' }
];

/**
 * Lightweight "Now" snapshot rendered on the About section.
 * Edit the strings here whenever life changes — kept intentionally short
 * so it can be scanned at a glance.
 */
export const NOW: Now = {
  // ISO date — shown next to the heading so visitors know how fresh this is.
  updated: "2026-12-13",
  items: [
    { emoji: "🎓", text: "Finishing my third semester of MSCS at USC" },
    { emoji: "🛠️", text: "Shipped Project Vimaan v0.2.0 — an offline voice copilot for X-Plane 12" },
    { emoji: "🩺", text: "Building PeakRoutine — AI health coaching against each user's own baseline" },
    { emoji: "🌎", text: "Based in Los Angeles, CA — open to Summer 2027 internships" }
  ]
};

export const EDUCATION: Education[] = [
  {
    id: 1,
    degree: "M.S. in Computer Science",
    school: "University of Southern California",
    // Month precision from public/resume.pdf. The career arc needs months:
    // a bare "2025" would be drawn from January, most of a year early.
    period: "Aug 2025 - Dec 2027 (Expected)",
    focus: "software",
    gpa: "3.67 / 4.0", 
    coursework: "Machine Learning, Operating Systems, Analysis of Algorithms (CSCI570), Database Systems (CSCI585), Programming Systems Design (CSCI455), Computer Networks (EE450)",
    image: "/USC.png",
    url: "https://www.usc.edu/" 
  },
  {
    id: 2,
    degree: "B.E. in Aerospace Engg.",
    school: "RV College of Engineering",
    period: "Aug 2018 - Jul 2022",
    focus: "aerospace",
    // Native 10-point CGPA, then the 4.0-scale figure the résumé PDF prints.
    // A recruiter sees both documents; with only the first number here they
    // read as different results. resumeParity.test.js holds them in agreement.
    gpa: "9.10 / 10.0 (3.86 / 4.0)",
    honors: "Silver Medalist",
    coursework: "Engineering Mathematics I-IV, Scientific Computing using MATLAB, Computational Advanced Numerical Methods, Programming in C, Mobile Application Development, Computational Fluid Dynamics, Finite Element Methods",
    image: "/RVCE.png",
    url: "https://www.rvce.edu.in/"
  },
  {
    id: 3,
    degree: "High School (Science)",
    school: "Study Hall",
    period: "2015 - 2017",
    gpa: "9.8 / 10.0",
    coursework: "Physics, Chemistry, Mathematics, Computer Science",
    image: "/shef.png",
    url: "https://studyhallschool.com/"
  }
];

export const PROJECTS: Project[] = [
  {
    id: 9,
    title: "PeakRoutine - AI Health & Wellness Platform",
    category: "AI/ML",
    status: "In Progress",
    description: "An AI health platform that scores sleep, movement and nutrition from wearable biometrics and coaches against each user's own baseline.",
    images: ["/peakroutine-app.jpg"],
    techStack: ["Claude", "FastAPI", "Spring Boot", "Python", "Health Connect", "Svix", "Android"],
    links: { github: null, demo: "https://www.peakroutinehealth.com/" }
  },
  {
    id: 1,
    title: "Project Vimaan",
    category: "AI/ML",
    status: "In Progress",
    description: "An offline voice copilot for X-Plane 12: offline speech, a joint intent-and-slot model, flight-context safety rules, and a check of the sim after every action.",
    images: ["/Xplane.jpg", "/Xplane2.jpg"],
    techStack: [
      "Python",
      "PyTorch",
      "Hugging Face Transformers",
      "DistilBERT",
      "Joint Intent & Slot Model",
      "Transformer Fine-Tuning",
      "Synthetic Data Generation",
      "Template-Holdout Evaluation",
      "Model Averaging",
      "Dynamic INT8 Quantization",
      "ONNX Runtime",
      "Vosk (Offline Speech Recognition)",
      "Silero VAD",
      "Text-to-Speech (TTS)",
      "X-Plane 12 SDK",
      "XPPython3",
      "Multiprocessing (JSON-lines IPC)",
      "FastAPI",
      "pytest",
      "GitHub Actions",
      "Git"
    ],
    links: { github: "https://github.com/hasnainrazaa03/Project-Vimaan", demo: null },
  },
  {
    id: 2,
    title: "Numerical Investigation of Store Separation from a Rectangular Cavity",
    category: "Aerospace",
    status: "Completed",
    description: "Transient CFD study of store separation from a weapons-bay cavity: ~200 automated six-degree-of-freedom simulations and 1.2 TB+ of aerodynamic data.",
    images: [
      "/DRDO1.png"
    ],
    techStack: [
      "ANSYS Fluent",
      "PyFluent Automation",
      "Transient CFD",
      "Overset Mesh",
      "6-DOF Store Motion",
      "k-ω SST Turbulence Model",
      "HPC Batch Execution",
      "Multivariate Regression",
      "Z-score Outlier Detection",
      "MATLAB Post-Processing",
      "3D Trajectory Visualization",
      "Python",
      "Git"
    ],
    links: { 
      github: null, 
      demo: null
    }
  },
  {
    id: 3,
    title: "Manzil Recipe Vault",
    category: "Full-Stack Web",
    status: "Completed",
    description: "A recipe-sharing web app with a hardened API: strict schemas on every endpoint that accepts input, server-side sanitization, and a recipe import guarded against request forgery.",
    images: [
      "/manzil-recipe-vault.jpg"
    ],
    techStack: [
      "React",
      "TypeScript",
      "TanStack Query",
      "Node.js",
      "Express.js",
      "MongoDB",
      "Mongoose",
      "MongoDB Indexing",
      "Zod Validation",
      "Firebase Authentication",
      "Cloudinary Signed Uploads",
      "TipTap Rich Text Editor",
      "DOMPurify (XSS Prevention)",
      "SSRF-safe URL Fetching",
      "Google Gemini API",
      "Debounced Search",
      "Vitest",
      "Git"
    ],
    links: {
      github: "https://github.com/hasnainrazaa03/Manzil-Recipe-Vault",
      demo: "https://manzil-recipe-vault.vercel.app/"
    },
  },
  {
    id: 4,
    title: "Orbit Expense Tracker",
    category: "Full-Stack Web",
    status: "Personal project",
    description: "A full-stack expense tracker for international students, with integer-cent money storage, an offline queue with idempotent replay, and Gemini-assisted statement import.",
    images: [
      "/orbit-expense-tracker.jpg"
    ],
    techStack: [
      "React",
      "TypeScript",
      "TanStack Query",
      "Node.js",
      "Express.js",
      "Prisma",
      "MongoDB",
      "Integer-cent Money Storage",
      "IndexedDB Offline Queue",
      "Idempotent Writes",
      "Frankfurter FX API",
      "Google Gemini API",
      "JWT Cookie Sessions + CSRF",
      "Debounced Autosave (800ms)",
      "Tailwind CSS",
      "Playwright",
      "Git"
    ],
    links: {
      github: "https://github.com/hasnainrazaa03/intelligent-expense-tracker",
      // Back up: the Vercel deployment now redirects here (checked 2026-12-13).
      demo: "https://www.orbitexpense.me/"
    },
  },
  {
    id: 5,
    title: "Numerical Investigation of Vortex Influence on NACA 4412 Airfoil",
    category: "Aerospace",
    status: "Completed",
    description: "CFD-based study of turbulent wake interactions and their impact on airfoil aerodynamic performance.",
    images: [
      "/CFDNACA.jpg"
    ],
    techStack: [
      "ANSYS Fluent",
      "PyFluent Automation",
      "Transient CFD",
      "Turbulent Wake Analysis",
      "Lift and Drag Coefficient Analysis",
      "Aerodynamic Coefficient Plotting",
      "Python",
      "Matplotlib",
      "Git"
    ],
    links: { github: null, demo: null },
    explorer: "thin-airfoil-lift",
  },
{
  id: 6,
  title: "Brain Tumor Segmentation (BraTS 2021 - Vision Transformer)",
  category: "AI/ML",
  status: "Completed",
  description: "Research project exploring Vision Transformer architectures for 3D brain tumor segmentation in the BraTS 2021 Challenge.",
  images: ["/ViT2.jpg", "/ViT.png"],
  techStack: [
    "Python",
    "PyTorch",
    "Vision Transformer",
    "3D Medical Image Segmentation",
    "Volumetric Patch Extraction",
    "Attention Mechanisms",
    "FEM-inspired Refinement",
    "Medical Imaging (MRI)",
    "NumPy",
    "Pandas",
    "Git"
  ],
  links: { github: null, demo: null }
},
{
  id: 7,
  title: "RVSAT-1 (Team Antariksh)",
  category: "Aerospace",
  status: "Completed",
  description: "Team Antariksh's 2U CubeSat, which flew on ISRO's PSLV-C60 in December 2024; I worked on its structures and led the programme through its design phase.",
  images: [
    "/RVSAT.png"
  ],
  techStack: [
    "CubeSat Structures (SMD)",
    "Systems Engineering",
    "ISRO Announcement of Opportunity",
    "Subsystem Coordination",
    "Aerospace Project Management",
    "Sponsorship & Procurement"
  ],
  links: { github: null, demo: "https://www.teamantariksh.in/rvsat/" }
},
{
  id: 8,
  title: "ReSOLV-1 (Team Antariksh)",
  category: "Aerospace",
  status: "Completed",
  description: "Team Antariksh's RESOLV sounding-rocket programme: I worked in its Aerodynamics subsystem and later led it as Project Manager through its design phase.",
  images: [
    "/insight1.jpg"
  ],
  techStack: [
    "Rocket Aerodynamics",
    "Aerodynamic Modeling",
    "Systems Engineering",
    "Aerospace Project Management",
    "Cross-functional Team Leadership",
    "Sponsorship & Procurement",
    "Project Coordination"
  ],
  links: { github: null, demo: "https://www.teamantariksh.in/resolv/" }
},
  {
    id: 10,
    title: "HireCraft",
    category: "AI/ML",
    status: "Runs locally",
    description: "A job-search app in which an LLM rewrites résumé bullets for a posting and a deterministic guardrail engine drops rewrites that introduce numbers or job keywords the master résumé does not back.",
    longDescription: "HireCraft takes a structured master résumé and a job posting, has an LLM rewrite how the experience reads for that job, and then checks the result in code instead of trusting the prompt. The model's output for each entry carries only an entry id, rewritten bullets, a relevance rank and an include flag, so employers, titles and dates are copied from the master and are never the model's to change. Every rewritten bullet is then vetted: a number that does not appear in the master résumé drops it, and so does a job keyword the candidate has never claimed. Month digits from dates are kept out of the allowed numbers, unknown proper nouns are flagged for review, and an entry whose rewrites all fail returns to its original wording, with everything removed shown alongside the reason. The checks are lexical and deterministic, and their precision and recall on real model output have not been measured. The same pipeline runs on Gemini, Claude or OpenAI behind one interface, using a response schema, a forced tool call or JSON mode, with every reply validated into the same Pydantic types and the tokens and estimated cost of each successful call recorded. A tailoring request returns 202 from FastAPI and runs on a Celery worker over Redis, which extracts the posting's requirements, rewrites, vets and typesets the PDF with Tectonic, escaping every template value in a single Jinja hook and running Tectonic in untrusted mode. The backend has 131 route handlers over 18 PostgreSQL tables and 39 Alembic migrations, and a pytest suite of more than 600 cases, 46 of them guardrail regression tests. It runs locally under Docker Compose and has not been deployed.",
    // Placeholder title card: the repository has no screenshot or diagram to
    // use. Replace with a real screenshot when one exists.
    images: ["/hirecraft-card.svg"],
    techStack: [
      "Python",
      "FastAPI",
      "LLM Output Guardrails",
      "Gemini, Claude & OpenAI APIs",
      "Celery",
      "Redis",
      "PostgreSQL",
      "SQLAlchemy",
      "Alembic",
      "Pydantic",
      "LaTeX (Tectonic)",
      "Jinja2",
      "React",
      "TypeScript",
      "TanStack Query",
      "Docker Compose",
      "pytest",
      "Chrome Extension (MV3)"
    ],
    links: { github: "https://github.com/hasnainrazaa03/HireCraft", demo: null },
  },
  {
    id: 11,
    title: "AegisRAG",
    category: "AI/ML",
    status: "Prototype",
    description: "A LangGraph question-answering prototype over uploaded documents, built over two days: Qdrant retrieval with reranking, per-chunk relevance grading, a critic step and a human approval pause before the answer.",
    longDescription: "AegisRAG answers questions about uploaded PDFs and text files. It was built over two days in June 2026 on LangGraph, using its conditional edges, a checkpointer and an interrupt, and its graph has five nodes. A supervisor decides whether a question needs retrieval at all and answers directly when it does not. The research node rewrites follow-up questions into standalone ones using the chat history, can append a model-written hypothetical answer to the query (HyDE, a toggle in the UI), pulls the top 10 chunks from Qdrant using local FastEmbed bge-small embeddings, reranks them with a FlashRank TinyBERT cross-encoder, and falls back to a DuckDuckGo search when the collection returns nothing. A grader keeps or drops each chunk, then the graph pauses so the user can approve or reject the retrieved context before the synthesizer streams an answer that is prompted to cite its sources by number. A critic prompt judges whether the draft is supported by the context and can send it back for another draft, with an iteration limit set in the UI (three by default). The Streamlit front end streams tokens, animates the graph's node transitions and projects the stored embeddings in 3D with PCA, and the model can be switched between Gemini 2.5 Flash with a local Llama 3 fallback, Claude 3.5 Sonnet and Llama 3. It is a prototype: retrieval is dense only, and answer quality has not been evaluated.",
    // Placeholder title card: the repository has no screenshot or diagram to
    // use. Replace with a real screenshot when one exists.
    images: ["/aegisrag-card.svg"],
    techStack: [
      "Python",
      "LangGraph",
      "LangChain",
      "Qdrant",
      "FastEmbed",
      "FlashRank Reranking",
      "HyDE Query Expansion",
      "Streamlit",
      "Gemini API",
      "Claude API",
      "Ollama (Llama 3)",
      "Plotly"
    ],
    links: { github: "https://github.com/hasnainrazaa03/AegisRAG", demo: null },
  },
  {
    id: 12,
    title: "AeroSynthX",
    category: "Aerospace",
    status: "Prototype",
    description: "A Python pipeline that converts a plain-English airfoil request into a schema-checked design intent, then computes the flow conditions and coordinates and writes OpenFOAM case files in code, leaving the language model nothing to do but fill the schema.",
    longDescription: "AeroSynthX takes a request such as ‘NACA 2412 at 50 m/s, 3 degrees alpha’ and runs it through a staged pipeline in which the language model never computes physics. Its only job is to return JSON that validates against a frozen Pydantic design-intent schema that rejects unknown keys and enforces an operating envelope: Mach below 0.3, angle of attack within 20 degrees either way, altitude up to 20 km. When validation fails, the parser re-prompts with the error report, up to two retries; when the provider fails, it falls back to a regex parser, which is also the default, converts units with pint and records every default it applies as an inferred assumption. Every derived quantity is then computed in code: 1976 US Standard Atmosphere properties with Sutherland viscosity, tested against tabulated values to within 0.5%; Reynolds number and Mach, re-checked against the envelope; k-ω SST inflow turbulence values; cosine-spaced NACA 4-digit coordinates; and an OpenFOAM case directory rendered from Jinja templates that fail on any undefined variable, with a SHA-256 manifest of every file. Around the pipeline sit a FastAPI service with 21 routes, hashed API keys with read and run scopes, token-bucket rate limiting, SQLite run history through SQLAlchemy, run ids derived from a hash of the request so a repeated request returns the completed run, per-run locks, cooperative cancellation and timeouts, and a content-addressed store that deduplicates generated files. The pytest suite has 519 cases. It is a prototype that generates case files, not CFD results: no case has been run through OpenFOAM, the XFOIL integration and the language-model path have been tested only against mocks and canned replies, and no aerodynamic output has been validated against reference data.",
    // Placeholder title card: the repository has no screenshot or diagram to
    // use. Replace with a real screenshot when one exists.
    images: ["/aerosynthx-card.svg"],
    techStack: [
      "Python",
      "Pydantic",
      "FastAPI",
      "SQLAlchemy",
      "SQLite",
      "Jinja2",
      "pint",
      "NumPy",
      "OpenAI-compatible API",
      "pytest"
    ],
    links: { github: "https://github.com/hasnainrazaa03/AeroSynthX", demo: null },
  },
  {
    id: 13,
    title: "OptiiFreight",
    category: "Full-Stack Web",
    status: "Prototype",
    description: "A two-sided freight marketplace prototype that matches partial truckloads with carriers' spare capacity, built on Firebase with Stripe Checkout, Firestore security rules and a server-enforced shipment lifecycle.",
    longDescription: "OptiiFreight is a marketplace in which shippers post partial loads and carriers with spare trailer space on their lanes take them on, with separate shipper, carrier and admin experiences in a React and TypeScript app. Booking and payment run on the server: 20 Firebase Cloud Functions (19 callable, one HTTP webhook), with Firestore security rules that refuse any client create or update on shipments. A shipment exists only after payment. A callable opens a Stripe Checkout session and a pending payment record; the signature-verified webhook skips events it has already processed and, inside one Firestore transaction, checks that the payment is still pending before it creates the shipment, finalizes the payment and notifies the shipper. Carriers then move the shipment through a six-state lifecycle enforced by a server-side transition table, where the first carrier to accept wins and delivery requires proof-of-delivery metadata. Carrier ranking, which runs in the browser, removes carriers that cannot take the freight (weight, volume, dimensions, pallets, refrigeration, hazmat) and scores the rest on cost, lane similarity, estimated detour, ETA risk and carrier margin, with a written explanation for each; the weights are hand-tuned heuristics, not a trained model. A lane-level demand and supply signal adjusts quotes, carriers can set policies that auto-accept matching loads inside a transaction, and location updates trigger geofence notifications and SLA exception checks. Admin access is a Firebase custom claim, checked in the rules and in every admin function, and admin actions go to an audit log that clients cannot write. The extracted business rules have 23 node:test unit tests and the security rules 12 emulator assertions. The live demo is the front end, deployed on Vercel. The OpenRouteService distance lookup and the Leaflet route map were first written by a collaborator.",
    images: ["/optiifreight.jpg"],
    techStack: [
      "React",
      "TypeScript",
      "Firebase Cloud Functions",
      "Cloud Firestore",
      "Firestore Security Rules",
      "Firebase Auth",
      "Firebase Storage",
      "Stripe Checkout",
      "Leaflet",
      "Recharts",
      "Gemini API",
      "node:test",
      "Vercel"
    ],
    links: { github: "https://github.com/hasnainrazaa03/OptiiFreight", demo: "https://optii-freight.vercel.app" },
  },
  {
    id: 14,
    title: "USC Banquet Operations Platform",
    category: "Full-Stack Web",
    status: "Deployed demo",
    description: "A banquet operations web app that turns Banquet Event Orders into staffed weekly shifts and fills them with a deterministic, seniority-first scheduler that records the reason for each pick.",
    longDescription: "A Next.js 14, TypeScript and PostgreSQL app for banquet staffing: Banquet Event Orders come in, become shifts on a Thursday-to-Wednesday operational week, and are filled from a staff roster. The Prisma schema has 28 models covering staff, seniority, weekly availability, time off, qualifications, a four-level venue hierarchy, event orders and their sections, schedules, shifts, role requirements, assignments and an audit log. An idempotent sync turns each order into an event and one padded shift per section, with role counts derived from the guest count, and runs when an order is created, when the schedule runs and when the board opens a week, without duplicating rows. The scheduler uses no model. For every open role slot it puts each active server through eight hard filters (already on the shift, missing a required qualification, outside their availability, on approved time off, overlapping another shift, a rest-gap rule, a 40-hour weekly cap and a six-day limit), ranks those who pass with tenure as the dominant term and small adjustments for hours already scheduled and venue preference, breaks ties by name, and stores the pick with its reason and an audit row. A call-out keeps the original assignment for the record, and replacements are ranked by tenure and weekly hours after the same eligibility checks, minus the six-day limit, but only suggested until a manager confirms one. Event orders can be typed, pasted, or read from PDFs with pdf.js and from photos with Tesseract.js OCR, both in the browser; a regex extractor fills the form, an optional OpenAI JSON extractor can override it when a key is configured, and nothing is saved until a person reviews and submits it. Sign-in uses jose-signed JWTs in httpOnly cookies with bcrypt-hashed passwords and Admin, Manager and Server role checks on the API routes, and the app prints a weekly roster and exports CSV. It is an MVP deployed on Vercel as a demo, and CI type-checks and builds it.",
    images: ["/usc-banquet.jpg"],
    techStack: [
      "Next.js 14",
      "TypeScript",
      "PostgreSQL",
      "Prisma",
      "Tailwind CSS",
      "JWT (jose)",
      "bcrypt",
      "pdf.js",
      "Tesseract.js OCR",
      "OpenAI API (optional)",
      "Zod",
      "Vercel"
    ],
    links: {
      github: "https://github.com/hasnainrazaa03/usc-tng-banquet-scheduling",
      demo: "https://usc-tng-banquet-scheduling.vercel.app"
    },
  }
];

/**
 * Achievements / badges wall — content-only, no images required. Each entry
 * renders as a card on the home page in `Achievements.jsx`. Add freely;
 * the grid auto-flows.
 *
 *   category : short tag rendered as a pill ("Award", "Certification", "Talk", ...)
 *   year     : string — appears as a small date label
 *   title    : the headline
 *   issuer   : organization name (optional but recommended for credibility)
 *   detail   : one-sentence description
 *   url      : optional outbound link (verifier / credential / talk recording)
 */
export const ACHIEVEMENTS: Achievement[] = [
  {
    category: "Scholarship",
    year: "2025",
    title: "USC Viterbi Graduate Scholarship",
    issuer: "University of Southern California",
    detail: "Merit-based award supporting MSCS studies at USC Viterbi.",
    url: null,
  },
  {
    category: "Academic",
    year: "2022",
    title: "B.E. in Aerospace — 9.10 / 10.0 CGPA (3.86 / 4.0)",
    issuer: "RV College of Engineering",
    detail: "Silver Medalist; graduated with distinction. Final-semester major project: the DRDO store-separation CFD study.",
    url: null,
  },
  {
    category: "Project",
    year: "2026",
    title: "Project Vimaan v0.2.0 — offline voice copilot for X-Plane 12",
    issuer: "Independent",
    detail: "Offline speech, a joint intent-and-slot model and flight-context safety rules; its models are released under Apache 2.0 with model cards.",
    url: "https://github.com/hasnainrazaa03/Project-Vimaan",
  },
  {
    category: "Leadership",
    year: "2022",
    title: "Project Manager — Team Antariksh",
    issuer: "RV College of Engineering",
    detail: "Led the satellite and sounding-rocket programmes of a 100+ member multidisciplinary student space team through their design and foundation phase.",
    url: "https://www.teamantariksh.in/",
  },
  {
    category: "Certification",
    year: "2023",
    title: "Deep Learning Specialization",
    issuer: "DeepLearning.AI · Coursera",
    detail: "5-course specialization covering CNNs, sequence models, and structured ML projects.",
    url: null,
  },
  {
    category: "Open Source",
    year: "2026",
    title: "1,000+ commits in 2026",
    issuer: "GitHub",
    detail: "Active contributor across personal ML, aerospace, and portfolio repos.",
    url: "https://github.com/hasnainrazaa03",
  },
];

export const SKILLS: SkillGroup[] = [
  { 
    category: "Languages", 
    icon: 'terminal',
    items: [
      { name: "Python", level: "Expert", pct: 95, image: "/icons/python.svg" },
      { name: "C++", level: "Expert", pct: 90, image: "/icons/cplusplus.svg" },
      { name: "C", level: "Expert", pct: 88, image: "/icons/c.svg" },
      { name: "MATLAB", level: "Expert", pct: 90, image: "/icons/matlab.png" },
      { name: "Java", level: "Intermediate", pct: 70, image: "/icons/java.svg" },
      { name: "JavaScript", level: "Intermediate", pct: 65, image: "/icons/javascript.svg" },
      { name: "TypeScript", level: "Intermediate", pct: 75, image: "/icons/typescript.svg" },
      { name: "SQL", level: "Advanced", pct: 85, image: "/icons/mysql.svg" },
      { name: "R", level: "Intermediate", pct: 70, image: "/icons/r.svg" }
    ]
  },
  { 
    category: "AI & ML", 
    icon: 'cpu',
    items: [
      { name: "PyTorch", level: "Expert", pct: 92, image: "/icons/pytorch.svg" },
      { name: "Computer Vision", level: "Expert", pct: 88, icon: 'eye' },
      { name: "TensorFlow", level: "Intermediate", pct: 75, image: "/icons/tensorflow.svg" },
      { name: "NLP", level: "Intermediate", pct: 70, icon: 'message-square-text' },
      { name: "Scikit-learn", level: "Expert", pct: 85, image: "/icons/scikitlearn.svg" },
      { name: "Transformers", level: "Advanced", pct: 90, icon: 'layers' },
      { name: "Transformer Fine-Tuning", level: "Advanced", pct: 88, icon: 'sliders-horizontal' },
      { name: "Prompt Engineering", level: "Advanced", pct: 90, icon: 'sparkles' },
      { name: "Hugging Face", level: "Advanced", pct: 88, image: "/icons/huggingface.svg" }
    ]
  },
  { 
    category: "Backend & Data", 
    icon: 'database',
    items: [
      { name: "SQL/Postgres", level: "Intermediate", pct: 78, image: "/icons/postgresql.svg" },
      { name: "MongoDB", level: "Intermediate", pct: 75, image: "/icons/mongodb.svg" },
      { name: "Node.js", level: "Intermediate", pct: 70, image: "/icons/nodejs.svg" },
      { name: "Docker", level: "Intermediate", pct: 65, image: "/icons/docker.svg" },
      { name: "REST APIs", level: "Expert", pct: 85, icon: 'webhook' },
      { name: "System Design", level: "Advanced", pct: 85, icon: 'network' },
      { name: "Concurrency Control", level: "Advanced", pct: 85, icon: 'git-merge' },
      { name: "Data Pipelines (ETL)", level: "Advanced", pct: 88, icon: 'workflow' },
      { name: "MongoDB Indexing", level: "Advanced", pct: 85, image: "/icons/mongodb.svg" },
      { name: "Express.js", level: "Advanced", pct: 80, image: "/icons/express.svg" }
    ]
  },
  { 
    category: "Aerospace & Tools", 
    icon: 'wind',
    items: [
      { name: "CFD Analysis", level: "Expert", pct: 95, icon: 'wind' },
      { name: "Ansys", level: "Expert", pct: 95, image: "/icons/ansys.svg" },
      { name: "CATIA", level: "Expert", pct: 95, image: "/icons/catia.png" },
      { name: "Simulink", level: "Expert", pct: 90, image: "/icons/simulink.png" },
      { name: "SolidWorks", level: "Intermediate", pct: 70, image: "/icons/solidworks.png" },
      { name: "Git", level: "Expert", pct: 88, image: "/icons/git.svg" },
      { name: "Linux", level: "Intermediate", pct: 75, image: "/icons/linux.svg" }
    ]
  },
];

export const EXPERIENCE: Experience[] = [
  {
    id: 1,
    role: "Software Engineer",
    company: "PeakRoutine",
    period: "Mar 2026 - Present",
    focus: "ai", // title is Software Engineer; the work is the LLM layer and risk models
    location: "Los Angeles, CA",
    logo: "/peakroutine.png",
    description: [
      "Built the LLM layer of an AI health platform scoring sleep, movement and nutrition from wearable biometrics, shipping natural-language meal logging, vision-based photo recognition and six-persona coaching grounded in each user's own data.",
      "Designed 7 acute pattern detectors and 8 chronic risk-trajectory models that score against rolling per-user baselines rather than population thresholds, flagging deviations with Z-score anomaly and CUSUM change-point detection.",
      "Engineered a 7-provider wearable ingestion platform feeding those models, with Svix HMAC-verified webhooks, event deduplication and idempotent upserts, then owned the Android bring-up to Health Connect and Samsung Health.",
      "Reached #4 Product of the Day on Product Hunt."
    ]
  },
  {
    id: 2,
    role: "AI Software Engineer Intern",
    company: "Sunbase Data",
    period: "May 2026 - Aug 2026",
    focus: "ai", // YOLO detection, a RAG sales agent and a sales-call pipeline
    location: "Orlando, FL (Remote)",
    logo: "/sunbase.png",
    description: [
      "Fine-tuned Ultralytics YOLO11 for multi-class roof-damage detection across 4 defect types on 5-7K annotated instances drawn from ~2,000 aerial and ground-level roof images, and served it from a containerized FastAPI microservice.",
      "Lifted the detector's mAP@50 from 0.61 to 0.69 by mining shadows, vents and solar-panel edges back as hard negatives, after isolating them as the dominant false-positive sources via per-class precision/recall and confidence-threshold analysis.",
      "Extended the team's GPT-4-class sales agent with LangChain RAG over Pinecone, adding conversation-history query rewriting and function-calling CRM tools for lead capture; validated on a 120-scenario suite with out-of-scope cases.",
      "Built the conversation-intelligence pipeline over 100+ recorded sales calls (75+ hours), running transcription and sentiment scoring on async Spring Boot workers with database-persisted job state and bounded retries, so a stalled job can be retried in place."
    ]
  },
  {
    id: 3,
    role: "Technology Analyst",
    company: "Deloitte",
    period: "Aug 2022 - Nov 2024",
    focus: "software", // mostly Pega workflow platform, REST orchestration and reporting; two LLM bullets of six
    location: "Bengaluru, India",
    logo: "/Deloitte.png",
    description: [
      "Automated customer onboarding for a Fortune 500 consumer-goods client in Pega PRPC, replacing a 16-day manual process with decision-tree routing across tax, credit and legal approvals and cutting it to 2.5 days, over 7,500 customer creations and 12,500 modifications in 35+ countries.",
      "Designed the REST orchestration layer that propagates validated master records from Pega into Informatica MDM and SAP at p95 under 2 s, with exponential-backoff retries and an exception queue that keeps bad records out of the workflow.",
      "Validated the resulting 44% latency reduction with a Welch two-sample t-test over 2,500+ before/after processing-time samples (p = 0.003), chosen for the sharply unequal variance before and after automation.",
      "Built 100+ parameterized ServiceNow reports feeding 3 dashboards from ~20 reusable SQL templates, with SLA logic that excludes pause time, tracks mid-resolution priority changes and applies business-hours rules by severity.",
      "Replaced manual intake triage with few-shot LLM classification that routes free-text requests into the 5 change types that set the approval chain, reaching 92% agreement with human annotators through an error-driven prompt-refinement loop.",
      "Built the preprocessing pipeline feeding that classifier, with automated quality checks, Z-score outlier filtering and PII masking, cutting data-preparation effort by about 30%."
    ]
  },
  {
    id: 4,
    role: "Research Intern (Part-time)",
    company: "Defence Research and Development Organisation (DRDO)",
    period: "Jan 2022 - Aug 2022",
    focus: "aerospace", // store-separation CFD
    location: "Bengaluru, India",
    logo: "/DRDO.png",
    description: [
      "Led a 4-engineer team studying store separation from a weapons-bay cavity (L/D = 5), automating transient CFD sweeps in ANSYS Fluent through PyFluent (k-ω SST, overset mesh, coupled 6-DOF motion) across ~200 release conditions.",
      "Turned a manual, GUI-driven per-case workflow into a scripted pipeline that ran unattended overnight on an HPC cluster, about ten cases a night where one had progressed in a working day.",
      "Generated a 1.2 TB+ aerodynamic dataset (~6 GB per case), with Python and MATLAB pipelines for Z-score outlier rejection (|Z| > 3, ~2-5% of points) and time-series feature extraction over 100,000+ datapoints.",
      "Fit multivariate regression over pressure and force coefficients to predict separation trajectories, isolating pitching moment as the dominant predictor and checking coefficient signs against known aerodynamics.",
      "Built MATLAB post-processing for 3D trajectory visualizations and time-history plots, and presented the results to military officers."
    ]
  },
  {
    id: 5,
    role: "Founding Engineer (Part-time)",
    company: "Prana.ai",
    period: "Sep 2019 - Dec 2021",
    focus: "ai", // medical-imaging ML pipelines
    location: "Remote",
    logo: "/Prana.png",
    description: [
      "Built the training-data pipeline for a medical-imaging startup's 3D models over 5M+ MRI/CT images from partner hospitals, with intensity normalization, 64×64×64 patch extraction from volumes too large for GPU memory, and class-balanced sampling against a 95:5 foreground imbalance.",
      "Trained depthwise-separable 3D CNNs for tumor segmentation, reaching under 0.8 s of GPU inference per volume with 8-40× fewer parameters than a standard 3D stack.",
      "Developed SO(3)-equivariant CNNs with the e3nn library for volumetric super-resolution, lifting reconstruction SSIM by about 35% over trilinear interpolation, with PSNR agreeing.",
      "One of four core engineers, working part-time alongside my undergraduate degree."
    ]
  },
  {
    id: 6,
    role: "Project Manager",
    company: "Team Antariksh",
    period: "Aug 2018 - Jul 2022",
    focus: "aerospace", // CubeSat and sounding-rocket programmes
    location: "Bengaluru, India",
    logo: "/ta.svg",
    description: [
      "Project Manager across both programmes of a 100+ member multidisciplinary student space team, the RVSAT-1 2U CubeSat and the RESOLV sounding-rocket programme (later flown as TARA-I), through their design and foundation phase.",
      "Progressed through four roles in four years: Structure, Material & Design on the satellite, Aerodynamics on the rocket, Head of Sponsorship, Marketing & Procurement, then Project Manager.",
      "Contributed to the ISRO Announcement of Opportunity proposals, the competitive national process through which RVSAT-1 won its flight opportunity.",
      "Coordinated subsystem leads across structures, aerodynamics, avionics, propulsion and recovery, and led sponsorship and procurement for both programmes.",
      "RVSAT-1 later flew on ISRO's PSLV-C60 (30 Dec 2024), built by later cohorts on the design foundation and specifications my batch handed forward."
    ]
  }
];