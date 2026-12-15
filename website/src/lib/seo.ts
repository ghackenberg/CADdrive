import { LOCALE_META, type Locale } from '../i18n/config';

export const SITE_URL = 'https://caddrive.org';
export const APP_URL = 'https://caddrive.com/';
export const PORTFOLIO_URL = 'https://hackenberg.tech/';
export const ORG_ID = '#organization';
export const WEBSITE_ID = '#website';
export const PERSON_ID = 'https://hackenberg.tech/#person';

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
    name: '#0 CADdrive Academy Welcome',
    description: 'Explore the collaborative 3D CAD platform and Academy curriculum. Learn how teams organize LDraw products, track revisions, and review designs in the browser.',
  },
  {
    videoId: '7XLLXCE93tQ',
    name: '#1 Platform & Workspace Tour',
    description: 'Tour the CADdrive workspace, product catalog, and browser-based 3D viewer. See how navigation, project panels, and interactive inspection tools fit together.',
  },
  {
    videoId: '3P_xzU2tfoU',
    name: '#2 User Accounts & Products',
    description: 'Sign in securely with email OTP codes and create your first collaborative 3D product. Configure product metadata, visibility, and workspace defaults cleanly.',
  },
  {
    videoId: 'pPwFeEcwHJo',
    name: '#3 Importing LDraw 3D Models',
    description: 'Import LDraw 3D models into CADdrive and organize part files in the browser. Inspect geometry, colors, and build steps using interactive 3D camera controls.',
  },
  {
    videoId: '4_l6cHL_pGA',
    name: '#4 Reusable LDraw Sub-models',
    description: 'Build hierarchical LDraw sub-models and structure reusable 3D assemblies. Navigate nested sub-parts cleanly and maintain modular designs across product revisions.',
  },
  {
    videoId: '-kfZBCqfVU0',
    name: '#5 Versions, Trees & Branches',
    description: 'Navigate the product version tree, compare model revisions side by side, and create branches. Merge concurrent edits safely without losing design history.',
  },
  {
    videoId: 'iPw1ZVCoYAw',
    name: '#6 Engineering Issues & Tasks',
    description: 'Create engineering issues, assign tasks, and link design reviews directly to models. Track open items from initial report through verification and resolution.',
  },
  {
    videoId: 'hcfXiIWVWbk',
    name: '#7 Comments & Design Threads',
    description: 'Collaborate with threaded comments attached to specific model versions and issues. Keep engineering feedback contextual, searchable, and traceable over time.',
  },
  {
    videoId: '8453tdBD_MU',
    name: '#8 Milestones & Team Releases',
    description: 'Plan engineering milestones, group target issues, and coordinate upcoming product releases. Monitor team progress toward shared delivery dates in one view.',
  },
  {
    videoId: 'ElMk23TXhzo',
    name: '#9 Team Members & Permissions',
    description: 'Invite team members to products and assign role-based permissions for managers, engineers, and customers. Control edit, review, and read access per project.',
  },
];

export const ACADEMY_VIDEOS_DE: VideoObjectInput[] = [
  {
    videoId: 'L0qtpFNmqxw',
    name: '#0 Willkommen in der Akademie',
    description: 'Lernen Sie die kollaborative 3D-CAD-Plattform CADdrive und den Aufbau der Akademie kennen. Entdecken Sie browserbasierte Produktentwicklung für ganze Teams.',
  },
  {
    videoId: '7XLLXCE93tQ',
    name: '#1 Plattform & Arbeitsbereich',
    description: 'Erhalten Sie einen Überblick über den CADdrive-Arbeitsbereich, den Produktkatalog und den 3D-Viewer. Sehen Sie, wie Navigation und Prüftools zusammenspielen.',
  },
  {
    videoId: '3P_xzU2tfoU',
    name: '#2 Benutzerkonten & Produkte',
    description: 'Melden Sie sich sicher per E-Mail-Einmalcode (OTP) an und legen Sie neue 3D-Produkte an. Verwalten Sie Produktdaten, Sichtbarkeit und Grundlagen im Team.',
  },
  {
    videoId: 'pPwFeEcwHJo',
    name: '#3 LDraw-Modelle importieren',
    description: 'Importieren Sie LDraw-3D-Modelle in CADdrive und strukturieren Sie Bauteile direkt im Browser. Prüfen Sie Geometrie, Farben und Bauschritte in der 3D-Ansicht.',
  },
  {
    videoId: '4_l6cHL_pGA',
    name: '#4 LDraw-Untermodelle nutzen',
    description: 'Erstellen Sie hierarchische LDraw-Untermodelle und wiederverwendbare Baugruppenstrukturen. Navigieren Sie sicher durch verschachtelte Teile und Revisionen.',
  },
  {
    videoId: '-kfZBCqfVU0',
    name: '#5 Versionen & Verzweigungen',
    description: 'Navigieren Sie durch den Versionsbaum, vergleichen Sie Revisionen und legen Sie Branches an. Führen Sie parallele Änderungen sauber und verlustfrei zusammen.',
  },
  {
    videoId: 'iPw1ZVCoYAw',
    name: '#6 Technische Issues & Tasks',
    description: 'Erfassen Sie technische Issues, weisen Sie Aufgaben zu und verknüpfen Sie Design-Reviews mit Modellen. Verfolgen Sie jeden Punkt bis zur finalen Lösung.',
  },
  {
    videoId: 'hcfXiIWVWbk',
    name: '#7 Kommentare & Design-Threads',
    description: 'Tauschen Sie sich über verknüpfte Kommentar-Threads direkt an Modellversionen und Issues aus. Halten Sie technisches Feedback jederzeit nachvollziehbar.',
  },
  {
    videoId: '8453tdBD_MU',
    name: '#8 Meilensteine & Lieferziele',
    description: 'Planen Sie Entwicklungsmeilensteine, bündeln Sie offene Issues und koordinieren Sie Releases. Behalten Sie den Team-Fortschritt und Liefertermine im Blick.',
  },
  {
    videoId: 'ElMk23TXhzo',
    name: '#9 Mitglieder & Zugriffsrechte',
    description: 'Laden Sie Teammitglieder ein und vergeben Sie Rollenrechte für Manager, Engineers und Customers. Steuern Sie Bearbeitungs- und Leserechte pro Produkt.',
  },
];

export const ACADEMY_VIDEOS_ES: VideoObjectInput[] = [
  {
    videoId: 'L0qtpFNmqxw',
    name: '#0 Bienvenida a la Academia',
    description: 'Descubre la plataforma colaborativa de CAD 3D CADdrive y el programa completo de la Academia. Aprende cómo los equipos organizan modelos y revisiones web.',
  },
  {
    videoId: '7XLLXCE93tQ',
    name: '#1 Resumen de la plataforma',
    description: 'Recorre el espacio de trabajo de CADdrive, el catálogo de productos y el visor 3D en el navegador. Conoce los paneles de navegación e inspección interactiva.',
  },
  {
    videoId: '3P_xzU2tfoU',
    name: '#2 Cuentas y productos en 3D',
    description: 'Inicia sesión con código OTP por correo electrónico y crea tu primer producto 3D colaborativo. Configura metadatos, visibilidad y ajustes iniciales del equipo.',
  },
  {
    videoId: 'pPwFeEcwHJo',
    name: '#3 Importar modelos de LDraw',
    description: 'Importa modelos 3D LDraw en CADdrive y organiza archivos de piezas directamente en el navegador. Inspecciona geometría, colores y pasos de montaje en 3D.',
  },
  {
    videoId: '4_l6cHL_pGA',
    name: '#4 Submodelos LDraw en árbol',
    description: 'Trabaja con submodelos LDraw jerárquicos y estructura ensamblajes reutilizables en equipo. Navega por piezas anidadas y mantén diseños modulares claros.',
  },
  {
    videoId: '-kfZBCqfVU0',
    name: '#5 Versiones y ramificación',
    description: 'Explora el árbol de versiones, compara revisiones de modelos y crea ramas de trabajo paralelas. Fusiona ediciones concurrentes sin perder el historial.',
  },
  {
    videoId: 'iPw1ZVCoYAw',
    name: '#6 Incidencias y tareas clave',
    description: 'Registra incidencias de ingeniería, asigna tareas y vincula revisiones de diseño a cada modelo. Haz seguimiento desde el reporte hasta la resolución final.',
  },
  {
    videoId: 'hcfXiIWVWbk',
    name: '#7 Comentarios y anotaciones',
    description: 'Colabora mediante hilos de comentarios vinculados a versiones de modelos e incidencias. Mantén el feedback técnico organizado, contextual y trazable.',
  },
  {
    videoId: '8453tdBD_MU',
    name: '#8 Hitos y entregas de equipo',
    description: 'Planifica hitos de ingeniería, agrupa incidencias objetivo y coordina próximas entregas del equipo. Supervisa el avance hacia fechas de lanzamiento.',
  },
  {
    videoId: 'ElMk23TXhzo',
    name: '#9 Miembros y roles de acceso',
    description: 'Invita a miembros del equipo y asigna permisos por rol para manager, engineer y customer. Controla el acceso de edición, revisión y lectura por producto.',
  },
];

export const ACADEMY_VIDEOS_ZH: VideoObjectInput[] = [
  {
    videoId: 'L0qtpFNmqxw',
    name: '#0 学院课程导览与平台入门',
    description: '介绍 CADdrive 协作式 3D CAD 平台与学院课程体系，了解团队如何在浏览器中管理产品并开展设计评审。',
  },
  {
    videoId: '7XLLXCE93tQ',
    name: '#1 平台与 3D 视图概览',
    description: '全面概览 CADdrive 工作区、产品目录与浏览器端 3D 视图器，演示面板导航、视图切换与检查工具的使用。',
  },
  {
    videoId: '3P_xzU2tfoU',
    name: '#2 账号登录与3D产品管理',
    description: '演示如何通过邮箱一次性验证码（OTP）安全登录并创建协作式 3D 产品，配置产品元数据、可见范围与工作区设置。',
  },
  {
    videoId: 'v799G0Z89lU',
    name: '#3 LDraw 模型与检查',
    description: '讲解如何在 CADdrive 中导入 LDraw 3D 模型并整理零件，使用交互式 3D 视角检查几何体与步骤。',
  },
  {
    videoId: '4_l6cHL_pGA',
    name: '#4 LDraw 层级子模型',
    description: '介绍如何构建层级化的 LDraw 子模型与可复用的装配结构，在嵌套零件树中清晰导航，并在多次产品修订中保持模块化设计。',
  },
  {
    videoId: '-kfZBCqfVU0',
    name: '#5 版本树、对比与分支合并',
    description: '演示如何浏览产品版本树、并排对比不同模型修订并创建开发分支，同时学习如何安全合并并发编辑而不丢失任何设计历史记录。',
  },
  {
    videoId: 'iPw1ZVCoYAw',
    name: '#6 工程议题与评审任务管理',
    description: '讲解如何创建工程议题、分配处理任务并将设计评审直接关联到三维模型，从问题提交、验证到最终闭环解决实现全流程可追溯。',
  },
  {
    videoId: 'hcfXiIWVWbk',
    name: '#7 模型评论与批注线程协作',
    description: '演示如何通过关联到具体模型版本和议题的评论线程开展团队协作，让工程反馈始终保持上下文清晰、易于检索并可长期追溯。',
  },
  {
    videoId: '8453tdBD_MU',
    name: '#8 设计里程碑与团队发布流',
    description: '介绍如何规划工程里程碑、归类目标议题并协调即将发布的产品版本，在一个统一视图中持续跟踪团队向共同交付日期的进展。',
  },
  {
    videoId: 'ElMk23TXhzo',
    name: '#9 团队成员与角色权限管理',
    description: '演示如何邀请团队成员加入产品并按角色分配管理、工程师与客户权限，并精细控制每个项目的编辑、评审与只读访问权限。',
  },
];

export const ACADEMY_VIDEOS_FR: VideoObjectInput[] = [
  {
    videoId: 'L0qtpFNmqxw',
    name: '#0 Bienvenue dans l’Académie',
    description: 'Découvrez la plateforme collaborative de CAO 3D CADdrive et le programme complet de l’Académie. Apprenez à organiser vos modèles et revues en ligne.',
  },
  {
    videoId: '7XLLXCE93tQ',
    name: '#1 Aperçu de la plateforme 3D',
    description: 'Explorez l’espace de travail CADdrive, le catalogue de produits et la visionneuse 3D web. Découvrez la navigation, les panneaux et les outils d’inspection.',
  },
  {
    videoId: '3P_xzU2tfoU',
    name: '#2 Comptes et produits en 3D',
    description: 'Connectez-vous par code OTP par e-mail et créez votre premier produit 3D collaboratif. Paramétrez les métadonnées, la visibilité et l’espace partagé.',
  },
  {
    videoId: 'pPwFeEcwHJo',
    name: '#3 Importer des modèles LDraw',
    description: 'Importez des modèles 3D LDraw dans CADdrive et organisez les pièces dans le navigateur. Inspectez la géométrie, les couleurs et les étapes d’assemblage.',
  },
  {
    videoId: '4_l6cHL_pGA',
    name: '#4 Sous-modèles hiérarchiques',
    description: 'Créez des sous-modèles LDraw hiérarchiques et des structures d’assemblage réutilisables. Naviguez dans les sous-ensembles et gardez des conceptions modulaires.',
  },
  {
    videoId: '-kfZBCqfVU0',
    name: '#5 Versions et ramification',
    description: 'Parcourez l’arbre des versions, comparez les révisions et créez des branches de travail. Fusionnez les modifications concurrentes sans perdre l’historique.',
  },
  {
    videoId: 'iPw1ZVCoYAw',
    name: '#6 Tickets et tâches d’équipe',
    description: 'Créez des tickets d’ingénierie, assignez des tâches et liez les revues de conception aux modèles. Suivez chaque demande jusqu’à sa résolution complète.',
  },
  {
    videoId: 'hcfXiIWVWbk',
    name: '#7 Commentaires sur modèles',
    description: 'Collaborez via des fils de commentaires liés aux versions de modèles et aux tickets. Gardez les retours techniques contextualisés et faciles à tracer.',
  },
  {
    videoId: '8453tdBD_MU',
    name: '#8 Jalons et livrables projet',
    description: 'Planifiez les jalons d’ingénierie, regroupez les tickets cibles et coordonnez les livrables. Suivez l’avancement de l’équipe vers les échéances clés.',
  },
  {
    videoId: 'ElMk23TXhzo',
    name: '#9 Membres et droits d’accès',
    description: 'Invitez des membres et attribuez des permissions par rôle pour manager, engineer et customer. Contrôlez les droits d’édition, de revue et de lecture.',
  },
];

export const ACADEMY_VIDEOS_JA: VideoObjectInput[] = [
  {
    videoId: 'L0qtpFNmqxw',
    name: '#0 アカデミー概要と学習案内',
    description: '協調型 3D CAD プラットフォーム CADdrive とアカデミー全体の構成を紹介します。ブラウザ上での製品整理やレビューの流れを学べます。',
  },
  {
    videoId: '7XLLXCE93tQ',
    name: '#1 プラットフォーム作業画面',
    description: 'CADdrive のワークスペース、製品カタログ、ブラウザベース 3D ビューアを解説します。画面構成や各種検査ツールの連携を確認できます。',
  },
  {
    videoId: '3P_xzU2tfoU',
    name: '#2 ユーザー認証と製品の作成',
    description: 'メール OTP による安全なログインと新しい 3D 製品の作成手順を学びます。製品のメタデータや公開設定、基本構成の整え方も解説します。',
  },
  {
    videoId: 'pPwFeEcwHJo',
    name: '#3 LDraw モデルと検査',
    description: 'CADdrive へ LDraw 3D モデルを取り込み、ブラウザ上で部品を整理します。対話的な操作で形状や色、組立手順を検査できます。',
  },
  {
    videoId: '4_l6cHL_pGA',
    name: '#4 LDraw 階層化モデル',
    description: '階層化された LDraw サブモデルと再利用可能なアセンブリ構造を設計します。入れ子の部品構成をたどり、保守しやすい設計を維持できます。',
  },
  {
    videoId: '-kfZBCqfVU0',
    name: '#5 バージョン管理とブランチ',
    description: 'バージョンツリーをたどり、リビジョン同士を比較してブランチを作成します。履歴を失うことなく並行編集を安全にマージする手順を解説します。',
  },
  {
    videoId: 'iPw1ZVCoYAw',
    name: '#6 Issue とタスク管理',
    description: '設計 Issue を起票してタスクを割り当て、デザインレビューをモデルに紐づけます。報告から検証、解決完了までの進行を一貫して追跡できます。',
  },
  {
    videoId: 'hcfXiIWVWbk',
    name: '#7 コメントとアノテーション',
    description: 'モデルバージョンや Issue に紐づくスレッド型コメントでチーム連携を行います。技術的なフィードバックを文脈ごと記録し、後から追跡できます。',
  },
  {
    videoId: '8453tdBD_MU',
    name: '#8 マイルストーンとリリース',
    description: '設計マイルストーンを計画し、対象 Issue をまとめて製品のリリースを調整します。共有の納期に向けたチームの進捗を一つの画面で確認できます。',
  },
  {
    videoId: 'ElMk23TXhzo',
    name: '#9 メンバー招待と権限の設定',
    description: '製品にメンバーを招待し、manager・engineer・customer の役割別権限を設定します。編集や閲覧のアクセス制御を学べます。',
  },
];

export const ACADEMY_VIDEOS_AR: VideoObjectInput[] = [
  {
    videoId: 'L0qtpFNmqxw',
    name: '#0 مقدمة إلى أكاديمية المنصة',
    description: 'استكشف منصة CADdrive التعاونية للتصميم ثلاثي الأبعاد ومنهج الأكاديمية الكامل. تعرّف على كيفية تنظيم المنتجات وتتبع المراجعات مباشرة داخل المتصفح.',
  },
  {
    videoId: '7XLLXCE93tQ',
    name: '#1 نظرة عامة على بيئة المنصة',
    description: 'جولة شاملة في مساحة عمل CADdrive وكتالوج المنتجات والعارض ثلاثي الأبعاد عبر المتصفح. شاهد كيفية تكامل أدوات التنقل ولوحات المشروع والفحص التفاعلي.',
  },
  {
    videoId: '3P_xzU2tfoU',
    name: '#2 إدارة الحسابات والمنتجات',
    description: 'سجّل الدخول بأمان عبر رمز التحقق OTP بالبريد الإلكتروني وأنشئ منتجك ثلاثي الأبعاد التعاوني الأول. اضبط البيانات الوصفية وإعدادات المساحة الأساسية.',
  },
  {
    videoId: 'pPwFeEcwHJo',
    name: '#3 استيراد وفحص نماذج LDraw',
    description: 'استورد نماذج LDraw ثلاثية الأبعاد إلى CADdrive ونظّم ملفات القطع مباشرة في المتصفح. افحص الهندسة والألوان وخطوات التجميع باستخدام أدوات التحكم.',
  },
  {
    videoId: '4_l6cHL_pGA',
    name: '#4 هيكلة نماذج LDraw الفرعية',
    description: 'ابنِ نماذج فرعية هرمية بصيغة LDraw ونظّم هياكل تجميع قابلة لإعادة الاستخدام بسهولة. تنقّل بين الأجزاء المتداخلة وحافظ على تصاميم معيارية واضحة.',
  },
  {
    videoId: '-kfZBCqfVU0',
    name: '#5 إدارة الإصدارات والتفرعات',
    description: 'تنقّل عبر شجرة الإصدارات وقارن مراجعات النماذج جنبًا إلى جنب وأنشئ فروع عمل متوازية. ادمج التعديلات المتزامنة بأمان دون فقدان سجل التصميم.',
  },
  {
    videoId: 'iPw1ZVCoYAw',
    name: '#6 البلاغات والمهام الهندسية',
    description: 'أنشئ بلاغات هندسية ووزّع المهام واربط مراجعات التصميم مباشرة بالنماذج ثلاثية الأبعاد. تابع كل عنصر من الإبلاغ الأولي حتى التحقق والإغلاق النهائي.',
  },
  {
    videoId: 'hcfXiIWVWbk',
    name: '#7 التعليقات وسلاسل الملاحظات',
    description: 'تعاون عبر سلاسل التعليقات المرتبطة بإصدارات النماذج والبلاغات الهندسية المحددة. حافظ على وضوح الملاحظات التقنية وسهولة البحث عنها وتتبعها دائمًا.',
  },
  {
    videoId: '8453tdBD_MU',
    name: '#8 المراحل الرئيسية والتسليم',
    description: 'خطّط للمراحل الهندسية الرئيسية وجمّع البلاغات المستهدفة ونسّق إصدارات المنتج القادمة. راقب تقدم الفريق نحو مواعيد التسليم المشتركة في شاشة واحدة.',
  },
  {
    videoId: 'ElMk23TXhzo',
    name: '#9 إدارة الأعضاء وصلاحياتهم',
    description: 'ادعُ أعضاء الفريق وخصّص صلاحيات الأدوار للمدير والمهندس والعميل بدقة عالية. تحكّم في مستويات التعديل والمراجعة والقراءة لكل منتج داخل المنصة.',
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

export function buildPersonNode(name = 'Dr. Georg Hackenberg'): JsonLdNode {
  if (name === 'Dr. Georg Hackenberg') {
    return {
      '@type': 'Person',
      '@id': PERSON_ID,
      name,
      url: 'https://hackenberg.tech/about/',
      sameAs: [
        PORTFOLIO_URL,
        'https://orcid.org/0000-0003-3913-4148',
        'https://www.linkedin.com/in/georghackenberg/',
        'https://github.com/ghackenberg',
        'https://scholar.google.com/citations?user=WS9Q3eYAAAAJ',
      ],
    };
  }
  return {
    '@type': 'Person',
    name,
  };
}

export function buildOrganizationNode(): JsonLdNode {
  return {
    '@type': 'Organization',
    '@id': ORG_ID,
    name: 'CADdrive — Virtual Engineering Research Group (VERG), FH OÖ',
    alternateName: 'CADdrive',
    url: SITE_URL,
    email: 'mail@caddrive.org',
    founder: buildPersonNode(),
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
      author: buildPersonNode(post.authorName),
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
      author: buildPersonNode(article.authorName),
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
