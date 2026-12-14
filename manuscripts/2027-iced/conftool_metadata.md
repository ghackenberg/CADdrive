# ConfTool Submission Metadata — ICED27 Hamburg (Paper 1)

> **Double-Blind Separation Note:** Author names, affiliations, ORCID identifiers, and contact details are kept **strictly outside** `main.docx` and `main.pdf` in this external ConfTool metadata file during initial Double-Blind Review (Submission Deadline: **07 December 2026, 23:59 GMT+2**). Upload only the anonymized `main.pdf` for initial review; upload `main.pdf` + `main.docx` for Camera-Ready (**05 March 2027**).

## Paper Title (Sentence Case)
Unified operation-centric 3D CAD version control, embedded 150% variability, browser-FEM, and replayable merging

## Author Metadata (ConfTool Entry Only — Omitted from Review PDF/DOCX)
- **Corresponding Author:** Prof. Dr. Georg Hackenberg (ORCID: `0000-0003-3913-4148`)
- **Affiliation:** School of Engineering, University of Applied Sciences Upper Austria (FH OÖ), 4600 Wels, Austria
- **Email:** `georg.hackenberg@fh-ooe.at`
- *(Add co-authors in ConfTool prior to final submission if applicable.)*

## ConfTool Abstract (841 characters — strict limit <= 900 characters)
Collaborative 3D CAD remains fragmented across parametric tools, PDM/PLM vaults, external 150% variability suites, and standalone solvers, hindering holistic process understanding in engineering practice and education. Following DRM and DSR, we present BrickCAD, a browser-native workbench unifying operation-centric version control, embedded 150% variability with Universal Variability Language (UVL) parity, and variant-aware simulation whose results reside directly in one model graph. For dependency inspection and non-destructive merging, BrickCAD combines dual-tree/3D transparency comparison with a three-pane merge workspace featuring common-ancestor replay and a variability save gate. Evaluation on a discrete-brick testbed confirms sub-5 ms derivation (N=512), 100% UVL parity across two 150% families, and analytical KLM workflow efficiency.

## Keywords (5 total: 3 ConfTool predefined + 2 custom)
1. Collaborative design *(predefined ConfTool list)*
2. Computer Aided Design (CAD) *(predefined ConfTool list)*
3. Product architecture *(predefined ConfTool list)*
4. Operation-Based Version Control *(custom)*
5. 150% Variability Modeling (UVR/UVL) *(custom)*

- **ConfTool String:** `Collaborative design, Computer Aided Design (CAD), Product architecture, Operation-Based Version Control, 150% Variability Modeling (UVR/UVL)`

## Main Topic (ConfTool Radio Selection)
- **Primary (Main Topic):** `Digital Engineering` *(Section: `DESIGN IN THE DIGITAL WORLD`, Value `224`)*
- **Alternative Main Topics:** `Product and system modelling` *(Section: `SYSTEMS DESIGN ON MULTIPLE SCALES`, Value `206`)*; `Platform design, modularization, product family design` *(Section: `SYSTEMS DESIGN ON MULTIPLE SCALES`, Value `208`)*

## ICED27 AI Policy Declaration (ConfTool Form & Paper Acknowledgement)
- **Tools & Models Used:** Google Gemini multi-tier models across `Flash`, `Flash-Lite`, and `Pro` classes utilized during **November–December 2026** under continuous human-on-the-loop steering.
- **Purpose & Scope:** Exploratory UI/UX prototyping, workbench interface and solver synchronization, automated unit/integration/viewport/solver/KLM verification scripting, programmatic diagram generation (`Figures 1, 2, and 5`), and English academic prose editing.
- **Validation & Safeguards:** All source code, `446` automated unit/integration tests across five subsystems (`363` workbench UI, `46` brick geometry & graph, `17` cloud sync, `13` client cache, `7` FEM solver), Browser-FEM scaling (`192–6,144` HEXA8 elements, `1.1k–33.8k` DOFs), `9` live desktop/laptop (`16:9`, `16:10`) 3D viewport inspections, UVR scaling (`N = 12..512`), Merge×UVR (`FPV Drone 150%`, `Modular Automation Cell 150%`), KLM benchmarks, double-blind anonymization scans, and scholarly claims were independently executed, inspected, and verified by the authors, who retain full accountability.
