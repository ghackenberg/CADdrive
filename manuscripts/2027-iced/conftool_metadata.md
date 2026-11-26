# ConfTool Submission Metadata — ICED27 Hamburg

> **Note:** Keep this metadata strictly outside `main.docx` and `main.pdf` during initial Double-Blind Review submission (Deadline: **07 December 2026, 23:59 GMT+2**). Upload `main.pdf` only for review; upload `main.pdf` + `main.docx` for Camera-Ready (**05 March 2027**).

## Paper Title (Sentence Case)
Agentic AI for evolving collaborative CAD platforms: Empirical telemetry and benchmarks across version merging, embedded variability, and UI ergonomics

## Author Metadata (ConfTool Entry Only — Omitted from Review PDF/DOCX)
- **Corresponding Author:** Prof. Dr. Georg Hackenberg (ORCID: `0000-0003-3913-4148`)
- **Affiliation:** School of Engineering, University of Applied Sciences Upper Austria (FH OÖ), 4600 Wels, Austria
- **Email:** `georg.hackenberg@fh-ooe.at`
- *(Add co-authors in ConfTool prior to final submission if applicable.)*

## ConfTool Abstract (851 characters — strict limit <= 900 characters)
Open collaborative web CAD platforms accumulate architectural debt across version graphs, embedded variability, and cross-device UIs. While recent agentic CAD research focuses on Greenfield single-part synthesis, this paper empirically evaluates how a human-steered 4-tier multi-agent hierarchy consolidates a full-stack web CAD workbench. Across 16 engineering batches (235.95 worker minutes, 96.17% prompt-cache hit), reasoning and verification consumed 88.0% of primary agent effort versus 12.0% code editing, resolving deep WebGL, OCCT-WASM, and matrix bugs. Automated benchmarks across two 150% product families (32 and 37 submodels) demonstrate <1 ms 3-way merge × UVR interoperability, 100% UVL parity, sub-5 ms scaling to 512 submodels (52.7–57.1% pruning), 0 px mobile overflow (53.2% canvas), and zero E2E runtime errors.

## Keywords (5 total: 3 ICED27-aligned + 2 domain-specific)
1. Artificial Intelligence in Design *(predefined ICED topic/keyword)*
2. Collaborative Design *(predefined ICED topic/keyword)*
3. Design Tools *(predefined ICED topic/keyword)*
4. Product Line Variability (UVR) *(custom)*
5. Agentic Platform Engineering *(custom)*

## Primary & Secondary ICED27 Topics
- **Primary:** Topic 6 — AI and Agentic Design / Machine Learning and Data-Driven Design / Human-Centred Design
- **Secondary:** Topic 8 — Advanced Collaborative Design; Topic 10 — Design Theory, Methods and Tools

## ICED27 AI Policy Declaration (ConfTool Form & Paper Acknowledgement)
- **Tools & Tiers Used:** Multi-tier LLM agent hierarchy (`Flash`, `Flash-Lite`, and `Pro` classes) orchestrated on `2026-11-25` under human-on-the-loop steering.
- **Purpose & Scope:** Repository consolidation refactoring, Three-Tier UVR/merge solver implementation, automated benchmark scripting (`EXP-1`–`EXP-6`), Crossref/arXiv bibliographic verification, telemetry/3D figure generation, and English academic prose refinement.
- **Validation & Safeguards:** All code edits, `monitor.db` metrics (`N = 16` batches), `EXP-1`–`EXP-6` benchmarks, 15/15 unit tests in `productboard-ldraw`, ESLint/TypeScript/Webpack static builds across 11/11 workspaces, headless Chromium E2E runs, double-blind anonymization, and scholarly claims were independently executed, reviewed, and verified by the authors, who retain full accountability.
