import { LOCALE_META, type Locale } from '../i18n/config';

export const SITE_URL = 'https://caddrive.org';
export const APP_URL = 'https://caddrive.com/';
export const ORG_ID = '#organization';
export const WEBSITE_ID = '#website';

export interface ImageObjectInput {
  url: string;
  width?: number;
  height?: number;
  caption?: string;
}

export interface BreadcrumbItemInput {
  name: string;
  url: string;
}

export interface FaqItemInput {
  question: string;
  answer: string;
}

export interface BlogPostingInput {
  headline: string;
  description: string;
  datePublished: Date | string;
  dateModified?: Date | string;
  authorName?: string;
  image: ImageObjectInput;
  url: string;
  tags?: string[];
}

export interface VideoObjectInput {
  videoId: string;
  name: string;
  description: string;
  thumbnailUrl?: string;
  uploadDate?: string;
  duration?: string;
}

export interface LearningResourceInput {
  name: string;
  description: string;
  educationalLevel?: string;
  learningResourceType?: string;
  videos: VideoObjectInput[];
}

export interface TechArticleInput {
  headline: string;
  description: string;
  datePublished?: Date | string;
  dateModified?: Date | string;
  authorName?: string;
  proficiencyLevel?: string;
  dependencies?: string;
  image?: ImageObjectInput;
}

export interface HowToStepInput {
  name: string;
  text: string;
  url?: string;
}

export interface HowToInput {
  name: string;
  description: string;
  steps: HowToStepInput[];
}

export interface ScholarlyArticleInput {
  id: string;
  title: string;
  description: string;
  authors: string[];
  year: number;
  proceedings: string;
  volume: number;
  pages: string;
  publisher: string;
  doi: string;
  doiUrl: string;
}

export interface BuildJsonLdGraphInput {
  locale: Locale;
  url: string;
  title: string;
  description: string;
  primaryImage?: ImageObjectInput;
  images?: ImageObjectInput[];
  breadcrumbs?: BreadcrumbItemInput[];
  faq?: FaqItemInput[];
  includeSoftwareApplication?: boolean;
  blogPosting?: BlogPostingInput;
  learningResource?: LearningResourceInput;
  techArticle?: TechArticleInput;
  howTo?: HowToInput;
  scholarlyArticles?: ScholarlyArticleInput[];
}

export interface JsonLdNode {
  '@type': string;
  '@id'?: string;
  [key: string]: unknown;
}

export interface JsonLdGraph {
  '@context': 'https://schema.org';
  '@graph': JsonLdNode[];
}

export const ACADEMY_PLAYLIST_URL =
  'https://www.youtube.com/playlist?list=PLDRMggayX5QfZoRfnbvmBvyPAAdVZNIvF';

export const ACADEMY_VIDEOS_EN: VideoObjectInput[] = [
  {
    videoId: 'L0qtpFNmqxw',
    name: '#0 Welcome to CADdrive Academy',
    description: 'Introduction to the CADdrive collaborative 3D CAD platform and Academy curriculum.',
  },
  {
    videoId: '7XLLXCE93tQ',
    name: '#1 Platform Overview',
    description: 'Overview of the CADdrive workspace, product catalog, and browser-based 3D viewer.',
  },
  {
    videoId: '3P_xzU2tfoU',
    name: '#2 Users & Products',
    description: 'Creating user accounts via email OTP and managing collaborative 3D products.',
  },
  {
    videoId: 'pPwFeEcwHJo',
    name: '#3 LDraw Models',
    description: 'Importing, organizing, and inspecting LDraw 3D models in CADdrive.',
  },
  {
    videoId: '4_l6cHL_pGA',
    name: '#4 LDraw Sub-models',
    description: 'Working with hierarchical sub-models and reusable assembly structures.',
  },
  {
    videoId: '-kfZBCqfVU0',
    name: '#5 Versions & Branching',
    description: 'Navigating the version tree, comparing revisions, and merging concurrent edits.',
  },
  {
    videoId: 'iPw1ZVCoYAw',
    name: '#6 Issues & Tasks',
    description: 'Tracking engineering issues, design reviews, and resolution workflows.',
  },
  {
    videoId: 'hcfXiIWVWbk',
    name: '#7 Comments & Annotations',
    description: 'Collaborating with threaded comments linked to model versions and issues.',
  },
  {
    videoId: '8453tdBD_MU',
    name: '#8 Milestones & Releases',
    description: 'Planning design milestones and coordinating team deliverables.',
  },
  {
    videoId: 'ElMk23TXhzo',
    name: '#9 Members & Permissions',
    description: 'Managing team members and role-based permissions (manager, engineer, customer).',
  },
];

export const ACADEMY_VIDEOS_DE: VideoObjectInput[] = [
  {
    videoId: 'L0qtpFNmqxw',
    name: '#0 Willkommen bei der CADdrive-Akademie',
    description: 'Einführung in die kollaborative 3D-CAD-Plattform CADdrive und den Aufbau der Akademie-Reihe.',
  },
  {
    videoId: '7XLLXCE93tQ',
    name: '#1 Plattform-Überblick',
    description: 'Überblick über den CADdrive-Arbeitsbereich, den Produktkatalog und den browserbasierten 3D-Viewer.',
  },
  {
    videoId: '3P_xzU2tfoU',
    name: '#2 Benutzer & Produkte',
    description: 'Anmeldung per E-Mail-Einmalcode (OTP) und Verwaltung kollaborativer 3D-Produkte.',
  },
  {
    videoId: 'pPwFeEcwHJo',
    name: '#3 LDraw-Modelle',
    description: 'Importieren, Strukturieren und Inspizieren von LDraw-3D-Modellen in CADdrive.',
  },
  {
    videoId: '4_l6cHL_pGA',
    name: '#4 LDraw-Untermodelle',
    description: 'Arbeiten mit hierarchischen Untermodellen und wiederverwendbaren Baugruppenstrukturen.',
  },
  {
    videoId: '-kfZBCqfVU0',
    name: '#5 Versionen & Verzweigungen',
    description: 'Navigation im Versionsbaum, Vergleichen von Revisionen und Zusammenführen paralleler Änderungen.',
  },
  {
    videoId: 'iPw1ZVCoYAw',
    name: '#6 Aufgaben & Issues',
    description: 'Nachverfolgung technischer Aufgaben, Design-Reviews und Freigabe-Workflows.',
  },
  {
    videoId: 'hcfXiIWVWbk',
    name: '#7 Kommentare & Anmerkungen',
    description: 'Zusammenarbeit mit verknüpften Kommentaren direkt an Modellversionen und Issues.',
  },
  {
    videoId: '8453tdBD_MU',
    name: '#8 Meilensteine & Releases',
    description: 'Planung von Entwicklungsmeilensteinen und Koordination von Team-Ergebnissen.',
  },
  {
    videoId: 'ElMk23TXhzo',
    name: '#9 Mitglieder & Berechtigungen',
    description: 'Verwaltung von Teammitgliedern und rollenbasierten Rechten (Manager, Engineer, Customer).',
  },
];

export const ACADEMY_VIDEOS_ES: VideoObjectInput[] = [
  {
    videoId: 'L0qtpFNmqxw',
    name: '#0 Bienvenida a la Academia CADdrive',
    description: 'Introducción a la plataforma colaborativa de CAD 3D CADdrive y al plan de estudios de la Academia.',
  },
  {
    videoId: '7XLLXCE93tQ',
    name: '#1 Resumen de la plataforma',
    description: 'Resumen del espacio de trabajo de CADdrive, el catálogo de productos y el visor 3D en el navegador.',
  },
  {
    videoId: '3P_xzU2tfoU',
    name: '#2 Usuarios y productos',
    description: 'Creación de cuentas mediante código OTP por correo electrónico y gestión de productos 3D colaborativos.',
  },
  {
    videoId: 'pPwFeEcwHJo',
    name: '#3 Modelos LDraw',
    description: 'Importación, organización e inspección de modelos 3D LDraw en CADdrive.',
  },
  {
    videoId: '4_l6cHL_pGA',
    name: '#4 Submodelos LDraw',
    description: 'Trabajo con submodelos jerárquicos y estructuras de ensamblaje reutilizables.',
  },
  {
    videoId: '-kfZBCqfVU0',
    name: '#5 Versiones y ramificación',
    description: 'Navegación por el árbol de versiones, comparación de revisiones y fusión de ediciones concurrentes.',
  },
  {
    videoId: 'iPw1ZVCoYAw',
    name: '#6 Incidencias y tareas',
    description: 'Seguimiento de incidencias de ingeniería, revisiones de diseño y flujos de resolución.',
  },
  {
    videoId: 'hcfXiIWVWbk',
    name: '#7 Comentarios y anotaciones',
    description: 'Colaboración mediante hilos de comentarios vinculados a versiones de modelos e incidencias.',
  },
  {
    videoId: '8453tdBD_MU',
    name: '#8 Hitos y entregas',
    description: 'Planificación de hitos de diseño y coordinación de entregables del equipo.',
  },
  {
    videoId: 'ElMk23TXhzo',
    name: '#9 Miembros y permisos',
    description: 'Gestión de miembros del equipo y permisos basados en roles (manager, engineer, customer).',
  },
];

export const ACADEMY_VIDEOS_ZH: VideoObjectInput[] = [
  {
    videoId: 'L0qtpFNmqxw',
    name: '#0 欢迎来到 CADdrive 学院',
    description: '介绍 CADdrive 协作式 3D CAD 平台及学院系列课程大纲。',
  },
  {
    videoId: '7XLLXCE93tQ',
    name: '#1 平台概览',
    description: '概览 CADdrive 工作区、产品目录以及基于浏览器的 3D 视图器。',
  },
  {
    videoId: '3P_xzU2tfoU',
    name: '#2 用户与产品',
    description: '通过邮箱一次性验证码（OTP）创建账号并管理协作式 3D 产品。',
  },
  {
    videoId: 'v799G0Z89lU',
    name: '#3 LDraw 模型',
    description: '在 CADdrive 中导入、组织与检查 LDraw 3D 模型。',
  },
  {
    videoId: '4_l6cHL_pGA',
    name: '#4 LDraw 子模型',
    description: '使用层级化子模型与可复用的装配结构进行建模。',
  },
  {
    videoId: '-kfZBCqfVU0',
    name: '#5 版本与分支',
    description: '浏览版本树、对比修订版本以及合并并发编辑。',
  },
  {
    videoId: 'iPw1ZVCoYAw',
    name: '#6 议题与任务',
    description: '跟踪工程议题、设计评审以及问题闭环流程。',
  },
  {
    videoId: 'hcfXiIWVWbk',
    name: '#7 评论与批注',
    description: '通过关联模型版本与议题的评论线程开展团队协作。',
  },
  {
    videoId: '8453tdBD_MU',
    name: '#8 里程碑与发布',
    description: '规划设计里程碑并协调团队交付成果。',
  },
  {
    videoId: 'ElMk23TXhzo',
    name: '#9 成员与权限',
    description: '管理团队成员以及基于角色的权限控制（manager、engineer、customer）。',
  },
];

export const ACADEMY_VIDEOS_FR: VideoObjectInput[] = [
  {
    videoId: 'L0qtpFNmqxw',
    name: '#0 Bienvenue à l’Académie CADdrive',
    description: 'Présentation de la plateforme collaborative de CAO 3D CADdrive et du programme de la série Académie.',
  },
  {
    videoId: '7XLLXCE93tQ',
    name: '#1 Aperçu de la plateforme',
    description: 'Visite guidée de l’espace de travail CADdrive, du catalogue de produits et de la visionneuse 3D dans le navigateur.',
  },
  {
    videoId: '3P_xzU2tfoU',
    name: '#2 Utilisateurs et produits',
    description: 'Création de comptes par code OTP par e-mail et gestion collaborative des produits 3D.',
  },
  {
    videoId: 'pPwFeEcwHJo',
    name: '#3 Modèles LDraw',
    description: 'Importation, organisation et inspection de modèles 3D LDraw dans CADdrive.',
  },
  {
    videoId: '4_l6cHL_pGA',
    name: '#4 Sous-modèles LDraw',
    description: 'Travail avec des sous-modèles hiérarchiques et des structures d’assemblage réutilisables.',
  },
  {
    videoId: '-kfZBCqfVU0',
    name: '#5 Versions et branches',
    description: 'Navigation dans l’arbre de versions, comparaison de révisions et fusion des modifications concurrentes.',
  },
  {
    videoId: 'iPw1ZVCoYAw',
    name: '#6 Tickets et tâches',
    description: 'Suivi des tickets d’ingénierie, revues de conception et flux de résolution.',
  },
  {
    videoId: 'hcfXiIWVWbk',
    name: '#7 Commentaires et annotations',
    description: 'Collaboration via des fils de commentaires liés aux versions de modèles et aux tickets.',
  },
  {
    videoId: '8453tdBD_MU',
    name: '#8 Jalons et livrables',
    description: 'Planification des jalons de conception et coordination des livrables d’équipe.',
  },
  {
    videoId: 'ElMk23TXhzo',
    name: '#9 Membres et permissions',
    description: 'Gestion des membres de l’équipe et des permissions basées sur les rôles (manager, engineer, customer).',
  },
];

export const ACADEMY_VIDEOS_JA: VideoObjectInput[] = [
  {
    videoId: 'L0qtpFNmqxw',
    name: '#0 CADdrive アカデミーへようこそ',
    description: '協調型 3D CAD プラットフォーム CADdrive とアカデミーカリキュラムの全体像を紹介します。',
  },
  {
    videoId: '7XLLXCE93tQ',
    name: '#1 プラットフォーム概要',
    description: 'CADdrive ワークスペース、製品カタログ、ブラウザベースの 3D ビューアの概要を解説します。',
  },
  {
    videoId: '3P_xzU2tfoU',
    name: '#2 ユーザーと製品管理',
    description: 'メール OTP によるアカウント作成と、協調型 3D 製品の管理方法を学びます。',
  },
  {
    videoId: 'pPwFeEcwHJo',
    name: '#3 LDraw モデル',
    description: 'CADdrive での LDraw 3D モデルのインポート、整理、検査方法を解説します。',
  },
  {
    videoId: '4_l6cHL_pGA',
    name: '#4 LDraw サブモデル',
    description: '階層化されたサブモデルと再利用可能なアセンブリ構造の操作方法を学びます。',
  },
  {
    videoId: '-kfZBCqfVU0',
    name: '#5 バージョン管理とブランチ',
    description: 'バージョンツリーの操作、リビジョン比較、並行編集のマージ手順を解説します。',
  },
  {
    videoId: 'iPw1ZVCoYAw',
    name: '#6 Issue とタスク',
    description: '設計課題（Issue）の追跡、デザインレビュー、解決ワークフローを学びます。',
  },
  {
    videoId: 'hcfXiIWVWbk',
    name: '#7 コメントとアノテーション',
    description: 'モデルバージョンや Issue に紐づいたスレッド型コメントでの協調作業を解説します。',
  },
  {
    videoId: '8453tdBD_MU',
    name: '#8 マイルストーンとリリース',
    description: '設計マイルストーンの計画とチーム成果物の調整方法を学びます。',
  },
  {
    videoId: 'ElMk23TXhzo',
    name: '#9 メンバーと権限管理',
    description: 'チームメンバーとロールベース権限（manager、engineer、customer）の管理方法を解説します。',
  },
];

export const ACADEMY_VIDEOS_AR: VideoObjectInput[] = [
  {
    videoId: 'L0qtpFNmqxw',
    name: '#0 مرحبًا بكم في أكاديمية CADdrive',
    description: 'مقدمة إلى منصة CADdrive التعاونية للتصميم ثلاثي الأبعاد ومنهج الأكاديمية.',
  },
  {
    videoId: '7XLLXCE93tQ',
    name: '#1 نظرة عامة على المنصة',
    description: 'نظرة شاملة على مساحة عمل CADdrive وكتالوج المنتجات والعارض ثلاثي الأبعاد في المتصفح.',
  },
  {
    videoId: '3P_xzU2tfoU',
    name: '#2 المستخدمون والمنتجات',
    description: 'إنشاء الحسابات عبر رمز التحقق OTP بالبريد الإلكتروني وإدارة المنتجات ثلاثية الأبعاد التعاونية.',
  },
  {
    videoId: 'pPwFeEcwHJo',
    name: '#3 نماذج LDraw',
    description: 'استيراد نماذج LDraw ثلاثية الأبعاد وتنظيمها وفحصها داخل CADdrive.',
  },
  {
    videoId: '4_l6cHL_pGA',
    name: '#4 النماذج الفرعية LDraw',
    description: 'العمل مع النماذج الفرعية الهرمية وهياكل التجميع القابلة لإعادة الاستخدام.',
  },
  {
    videoId: '-kfZBCqfVU0',
    name: '#5 الإصدارات والتفرع',
    description: 'التنقل في شجرة الإصدارات ومقارنة المراجعات ودمج التعديلات المتزامنة.',
  },
  {
    videoId: 'iPw1ZVCoYAw',
    name: '#6 البلاغات والمهام',
    description: 'تتبع المهام الهندسية ومراجعات التصميم ومسارات المعالجة والإغلاق.',
  },
  {
    videoId: 'hcfXiIWVWbk',
    name: '#7 التعليقات والملاحظات',
    description: 'التعاون عبر سلاسل التعليقات المرتبطة بإصدارات النماذج والبلاغات.',
  },
  {
    videoId: '8453tdBD_MU',
    name: '#8 المراحل الرئيسية والإصدارات',
    description: 'تخطيط مراحل التطوير وتنسيق مخرجات الفريق.',
  },
  {
    videoId: 'ElMk23TXhzo',
    name: '#9 الأعضاء والصلاحيات',
    description: 'إدارة أعضاء الفريق والصلاحيات المعتمدة على الأدوار (manager وengineer وcustomer).',
  },
];

export function getAcademyVideos(locale: Locale): VideoObjectInput[] {
  if (locale === 'de') return ACADEMY_VIDEOS_DE;
  if (locale === 'es') return ACADEMY_VIDEOS_ES;
  if (locale === 'zh') return ACADEMY_VIDEOS_ZH;
  if (locale === 'fr') return ACADEMY_VIDEOS_FR;
  if (locale === 'ja') return ACADEMY_VIDEOS_JA;
  if (locale === 'ar') return ACADEMY_VIDEOS_AR;
  return ACADEMY_VIDEOS_EN;
}

function toAbsoluteUrl(urlOrPath: string): string {
  if (urlOrPath.startsWith('http://') || urlOrPath.startsWith('https://')) {
    return urlOrPath;
  }
  const normalized = urlOrPath.startsWith('/') ? urlOrPath : `/${urlOrPath}`;
  return `${SITE_URL}${normalized}`;
}

function toIsoDate(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function buildImageObject(input: ImageObjectInput): JsonLdNode {
  const node: JsonLdNode = {
    '@type': 'ImageObject',
    url: toAbsoluteUrl(input.url),
  };
  if (typeof input.width === 'number') {
    node.width = input.width;
  }
  if (typeof input.height === 'number') {
    node.height = input.height;
  }
  if (input.caption) {
    node.caption = input.caption;
  }
  return node;
}

export function buildOrganizationNode(): JsonLdNode {
  return {
    '@type': 'Organization',
    '@id': ORG_ID,
    name: 'CADdrive — Virtual Engineering Research Group (VERG), FH OÖ',
    alternateName: 'CADdrive',
    url: SITE_URL,
    email: 'mail@caddrive.org',
    logo: buildImageObject({
      url: '/og/home-en.png',
      width: 1200,
      height: 630,
      caption: 'CADdrive Precision Light Logo',
    }),
    sameAs: [
      'https://github.com/ghackenberg/caddrive',
      'https://www.linkedin.com/company/caddrive/',
      ACADEMY_PLAYLIST_URL,
    ],
  };
}

export function buildWebSiteNode(): JsonLdNode {
  return {
    '@type': 'WebSite',
    '@id': WEBSITE_ID,
    name: 'CADdrive',
    url: SITE_URL,
    inLanguage: ['en', 'de', 'es', 'zh-CN', 'fr', 'ja', 'ar'],
    publisher: { '@id': ORG_ID },
  };
}

export function buildSoftwareApplicationNode(locale: Locale): JsonLdNode {
  return {
    '@type': 'SoftwareApplication',
    name: 'CADdrive',
    applicationCategory: 'DesignApplication',
    operatingSystem: 'Web',
    isAccessibleForFree: true,
    license: 'https://github.com/ghackenberg/caddrive',
    url: APP_URL,
    inLanguage: LOCALE_META[locale].htmlLang,
    publisher: { '@id': ORG_ID },
  };
}

export function buildVideoObjectNode(video: VideoObjectInput): JsonLdNode {
  const embedUrl = `https://www.youtube-nocookie.com/embed/${video.videoId}`;
  const watchUrl = `https://www.youtube.com/watch?v=${video.videoId}`;
  const thumbnailUrl = video.thumbnailUrl
    ? toAbsoluteUrl(video.thumbnailUrl)
    : `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`;

  const node: JsonLdNode = {
    '@type': 'VideoObject',
    name: video.name,
    description: video.description,
    thumbnailUrl,
    embedUrl,
    url: watchUrl,
  };
  if (video.uploadDate) {
    node.uploadDate = video.uploadDate;
  }
  if (video.duration) {
    node.duration = video.duration;
  }
  return node;
}

export function buildJsonLdGraph(input: BuildJsonLdGraphInput): JsonLdGraph {
  const inLanguage = LOCALE_META[input.locale].htmlLang;
  const pageUrl = toAbsoluteUrl(input.url);
  const graph: JsonLdNode[] = [buildOrganizationNode(), buildWebSiteNode()];

  const webPageNode: JsonLdNode = {
    '@type': 'WebPage',
    '@id': `${pageUrl}#webpage`,
    url: pageUrl,
    name: input.title,
    description: input.description,
    inLanguage,
    isPartOf: { '@id': WEBSITE_ID },
  };

  if (input.primaryImage) {
    webPageNode.primaryImageOfPage = buildImageObject(input.primaryImage);
  }

  graph.push(webPageNode);

  if (input.includeSoftwareApplication) {
    graph.push(buildSoftwareApplicationNode(input.locale));
  }

  if (input.breadcrumbs && input.breadcrumbs.length > 0) {
    graph.push({
      '@type': 'BreadcrumbList',
      itemListElement: input.breadcrumbs.map((crumb, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: crumb.name,
        item: toAbsoluteUrl(crumb.url),
      })),
    });
  }

  if (input.blogPosting) {
    const post = input.blogPosting;
    const postUrl = toAbsoluteUrl(post.url);
    const blogNode: JsonLdNode = {
      '@type': 'BlogPosting',
      headline: post.headline,
      description: post.description,
      datePublished: toIsoDate(post.datePublished),
      dateModified: toIsoDate(post.dateModified ?? post.datePublished),
      inLanguage,
      author: {
        '@type': 'Person',
        name: post.authorName ?? 'Dr. Georg Hackenberg',
      },
      publisher: { '@id': ORG_ID },
      image: buildImageObject(post.image),
      mainEntityOfPage: {
        '@type': 'WebPage',
        '@id': postUrl,
      },
    };
    if (post.tags && post.tags.length > 0) {
      blogNode.keywords = post.tags.join(', ');
    }
    graph.push(blogNode);
  }

  if (input.learningResource) {
    const lr = input.learningResource;
    graph.push({
      '@type': 'LearningResource',
      name: lr.name,
      description: lr.description,
      educationalLevel: lr.educationalLevel ?? 'Beginner to Advanced',
      learningResourceType: lr.learningResourceType ?? 'Video Tutorial Series',
      inLanguage,
      isAccessibleForFree: true,
      url: pageUrl,
      sameAs: ACADEMY_PLAYLIST_URL,
      provider: { '@id': ORG_ID },
      hasPart: lr.videos.map(buildVideoObjectNode),
    });
  }

  if (input.techArticle) {
    const article = input.techArticle;
    const techNode: JsonLdNode = {
      '@type': 'TechArticle',
      headline: article.headline,
      description: article.description,
      inLanguage,
      author: {
        '@type': 'Person',
        name: article.authorName ?? 'Dr. Georg Hackenberg',
      },
      publisher: { '@id': ORG_ID },
      mainEntityOfPage: {
        '@type': 'WebPage',
        '@id': pageUrl,
      },
    };
    if (article.datePublished) {
      techNode.datePublished = toIsoDate(article.datePublished);
      techNode.dateModified = toIsoDate(article.dateModified ?? article.datePublished);
    }
    if (article.proficiencyLevel) {
      techNode.proficiencyLevel = article.proficiencyLevel;
    }
    if (article.dependencies) {
      techNode.dependencies = article.dependencies;
    }
    if (article.image) {
      techNode.image = buildImageObject(article.image);
    }
    graph.push(techNode);
  }

  if (input.howTo && input.howTo.steps.length > 0) {
    graph.push({
      '@type': 'HowTo',
      name: input.howTo.name,
      description: input.howTo.description,
      inLanguage,
      step: input.howTo.steps.map((step, index) => ({
        '@type': 'HowToStep',
        position: index + 1,
        name: step.name,
        text: step.text,
        ...(step.url ? { url: toAbsoluteUrl(step.url) } : {}),
      })),
    });
  }

  if (input.scholarlyArticles && input.scholarlyArticles.length > 0) {
    for (const article of input.scholarlyArticles) {
      graph.push({
        '@type': 'ScholarlyArticle',
        '@id': `${pageUrl}#${article.id}`,
        headline: article.title,
        name: article.title,
        description: article.description,
        author: article.authors.map((name) => ({
          '@type': 'Person',
          name,
        })),
        datePublished: String(article.year),
        isPartOf: {
          '@type': 'Periodical',
          name: article.proceedings,
          volumeNumber: String(article.volume),
        },
        pagination: article.pages,
        publisher: {
          '@type': 'Organization',
          name: article.publisher,
        },
        identifier: {
          '@type': 'PropertyValue',
          propertyID: 'DOI',
          value: article.doi,
        },
        sameAs: article.doiUrl,
        url: article.doiUrl,
      });
    }
  }

  if (input.faq && input.faq.length > 0) {
    graph.push({
      '@type': 'FAQPage',
      mainEntity: input.faq.map((item) => ({
        '@type': 'Question',
        name: item.question,
        acceptedAnswer: {
          '@type': 'Answer',
          text: item.answer,
        },
      })),
    });
  }

  if (input.images && input.images.length > 0) {
    for (const img of input.images) {
      graph.push(buildImageObject(img));
    }
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}
