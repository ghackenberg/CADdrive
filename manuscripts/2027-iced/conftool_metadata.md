# ConfTool Submission Metadata — ICED27 Hamburg (Paper 1)

> **Double-Blind Separation Note:** Author names, affiliations, ORCID identifiers, and contact details are kept **strictly outside** `main.docx` and `main.pdf` in this external ConfTool metadata file during initial Double-Blind Review (Submission Deadline: **07 December 2026, 23:59 GMT+2**). Upload only the anonymized `main.pdf` for initial review; upload `main.pdf` + `main.docx` for Camera-Ready (**05 March 2027**).

## Paper Title (Sentence Case)
Unified operation-centric 3D CAD version control, embedded 150% variability, browser-FEM, and replayable merging

## Author Metadata (ConfTool Entry Only — Omitted from Review PDF/DOCX)
- **Corresponding Author:** Prof. Dr. Georg Hackenberg (ORCID: `0000-0003-3913-4148`)
- **Affiliation:** School of Engineering, University of Applied Sciences Upper Austria (FH OÖ), 4600 Wels, Austria
- **Email:** `georg.hackenberg@fh-ooe.at`
- *(Add co-authors in ConfTool prior to final submission if applicable.)*

## ConfTool Abstract (884 characters — strict limit <= 900 characters)
Collaborative 3D CAD remains fragmented across parametric tools, product data vaults, external 150% variability suites, and standalone structural solvers, causing synchronization lag and high cognitive load. BrickCAD unifies operation-centric version control, embedded three-tier 150% variability with Universal Variability Language (UVL) support, and non-blocking in-browser finite element analysis within one model graph and version tree. For edit comprehension and non-destructive merging, BrickCAD adds synchronized dual-tree comparison with 3D transparency and a three-pane merge workspace with common-ancestor replay, ancestor difference badges, and a variability save gate. Verification shows 446/446 passing tests, <10⁻⁶ solver error (9.53–405.36 ms), 4.648 ms variability derivation (N=512), 100% UVL parity, 9/9 desktop/laptop checks, and 6.60 s (-63.9%) variant derivation.

## Keywords (5 total: 3 ICED27-aligned + 2 domain-specific)
1. Collaborative Design *(predefined ICED topic/keyword)*
2. Design Tools *(predefined ICED topic/keyword)*
3. Product Architecture *(predefined ICED topic/keyword)*
4. Operation-Based Version Control *(custom)*
5. 150% Variability Modeling (UVR/UVL) *(custom)*

## Primary & Secondary ICED27 Topics
- **Primary:** Topic 8 — Advanced Collaborative Design
- **Secondary:** Topic 10 — Design Theory, Methods and Tools; Topic 1 — Systems Engineering and Product Architecture

## ICED27 AI Policy Declaration (ConfTool Form & Paper Acknowledgement)
- **Tools & Models Used:** Google Gemini multi-tier models across `Flash`, `Flash-Lite`, and `Pro` classes utilized during **November–December 2026** under continuous human-on-the-loop steering.
- **Purpose & Scope:** Exploratory UI/UX prototyping, workbench interface and solver synchronization, automated unit/integration/viewport/solver/KLM verification scripting, programmatic diagram generation (`Figures 1, 2, and 5`), and English academic prose editing.
- **Validation & Safeguards:** All source code, `446` automated unit/integration tests across five subsystems (`363` workbench UI, `46` brick geometry & graph, `17` cloud sync, `13` client cache, `7` FEM solver), Browser-FEM scaling (`192–6,144` HEXA8 elements, `1.1k–33.8k` DOFs), `9` live desktop/laptop (`16:9`, `16:10`) 3D viewport inspections, UVR scaling (`N = 12..512`), Merge×UVR (`FPV Drone 150%`, `Modular Automation Cell 150%`), KLM benchmarks, double-blind anonymization scans, and scholarly claims were independently executed, inspected, and verified by the authors, who retain full accountability.
