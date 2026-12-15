import type { Locale } from '../i18n/config';

export interface Publication {
  id: string;
  year: number;
  venueBadge: string;
  authors: string[];
  title: string;
  proceedings: string;
  volume: number;
  pages: string;
  publisher: string;
  doi: string;
  doiUrl: string;
  portfolioUrl?: string;
  summary: Record<Locale, string>;
  bibtex: string;
}

export const PUBLICATIONS: Publication[] = [
  {
    id: 'hackenberg2025first',
    year: 2025,
    venueBadge: 'ICED25',
    authors: ['Georg Hackenberg', 'Christian Zehetner'],
    title:
      'First experiences from using CADdrive with digital LEGO for product design and systems engineering education',
    proceedings: 'Proceedings of the Design Society',
    volume: 5,
    pages: '1823–1832',
    publisher: 'Cambridge University Press',
    doi: '10.1017/pds.2025.10196',
    doiUrl: 'https://doi.org/10.1017/pds.2025.10196',
    portfolioUrl: 'https://hackenberg.tech/publications/2025_08_11_design_society/',
    summary: {
      en: 'Evaluates CADdrive in university product design and systems engineering courses using digital LEGO assemblies, analyzing student workflows, version trees, and collaborative modeling.',
      de: 'Evaluiert den Einsatz von CADdrive mit digitalem LEGO in Hochschullehrveranstaltungen für Produktentwicklung und Systems Engineering und analysiert studentische Arbeitsabläufe, Versionsbäume und kollaboratives Modellieren.',
      es: 'Evalúa el uso de CADdrive con LEGO digital en cursos universitarios de diseño de productos e ingeniería de sistemas, analizando los flujos de trabajo estudiantiles, árboles de versiones y modelado colaborativo.',
      fr: 'Évalue l’utilisation de CADdrive avec des briques LEGO numériques dans les cours universitaires de conception de produits et d’ingénierie système, en analysant les flux de travail des étudiants, les arbres de versions et la modélisation collaborative.',
      zh: '评估 CADdrive 结合数字乐高（LEGO）在高校产品设计与系统工程教学中的应用实践，分析学生工作流、版本树与协同建模体验。',
      ja: 'デジタル LEGO を用いた大学の製品設計・システムズエンジニアリング講義における CADdrive の活用を評価し、学生のワークフローやバージョンツリー、協調モデリングを分析しています。',
      ar: 'يقيّم استخدام CADdrive مع نماذج LEGO الرقمية في مساقات تصميم المنتجات وهندسة النظم الجامعية، مع تحليل سير عمل الطلبة وأشجار الإصدارات والنمذجة التعاونية.',
    },
    bibtex: `@article{hackenberg2025first,
  title={First experiences from using CADdrive with digital LEGO for product design and systems engineering education},
  author={Hackenberg, Georg and Zehetner, Christian},
  journal={Proceedings of the Design Society},
  volume={5},
  pages={1823--1832},
  year={2025},
  publisher={Cambridge University Press},
  doi={10.1017/pds.2025.10196}
}`,
  },
  {
    id: 'hackenberg2023github',
    year: 2023,
    venueBadge: 'ICED23',
    authors: ['Georg Hackenberg', 'Christian Zehetner', 'Dominik Frühwirth'],
    title: 'GitHub for product development – How could that look like?',
    proceedings: 'Proceedings of the Design Society',
    volume: 3,
    pages: '2055–2064',
    publisher: 'Cambridge University Press',
    doi: '10.1017/pds.2023.206',
    doiUrl: 'https://doi.org/10.1017/pds.2023.206',
    portfolioUrl: 'https://hackenberg.tech/publications/2023_07_24_design_society/',
    summary: {
      en: 'Introduces the foundational vision of bringing GitHub-style branching, merging, issue tracking, and browser-based 3D CAD collaboration to product development.',
      de: 'Stellt das grundlegende Konzept vor, GitHub-ähnliche Verzweigungen, Merges, Issue-Tracking und browserbasierte 3D-CAD-Zusammenarbeit auf die Produktentwicklung zu übertragen.',
      es: 'Presenta la visión fundamental de trasladar la ramificación, fusión, seguimiento de incidencias y colaboración CAD 3D en el navegador al estilo GitHub al desarrollo de productos.',
      fr: 'Présente la vision fondatrice consistant à transposer le travail par branches, la fusion, le suivi des tickets et la collaboration CAO 3D dans le navigateur à la manière de GitHub au développement de produits.',
      zh: '提出了将 GitHub 式的分支管理、合并、问题追踪与浏览器端 3D CAD 协同引入产品开发的基础构想。',
      ja: 'GitHub のようなブランチ管理、マージ、イシュー管理、ブラウザベースの 3D CAD 協調作業を製品開発へ導入する基礎構想を提示しています。',
      ar: 'يقدّم الرؤية التأسيسية لنقل آليات GitHub مثل التفريع والدمج وتتبع المشكلات والتعاون ثلاثي الأبعاد عبر المتصفح إلى تطوير المنتجات.',
    },
    bibtex: `@article{hackenberg2023github,
  title={GitHub for product development -- How could that look like?},
  author={Hackenberg, Georg and Zehetner, Christian and Fr{\\"u}hwirth, Dominik},
  journal={Proceedings of the Design Society},
  volume={3},
  pages={2055--2064},
  year={2023},
  publisher={Cambridge University Press},
  doi={10.1017/pds.2023.206}
}`,
  },
];
