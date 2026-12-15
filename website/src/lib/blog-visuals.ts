import type { ImageMetadata } from 'astro';
import type { Locale } from '../i18n/config';

import editorUvrImg from '../assets/screenshots/editor-3tier-uvr.png';
import versionTreeImg from '../assets/screenshots/version-tree.png';
import femOverlayImg from '../assets/screenshots/fem-hexa8-overlay.png';
import threePaneMergeImg from '../assets/screenshots/three-pane-merge.png';
import collaborationIssuesImg from '../assets/screenshots/collaboration-issues.png';
import geometryExportImg from '../assets/screenshots/geometry-export.png';
import ldrawEditorImg from '../assets/screenshots/ldraw-editor.png';

import threeTierSvg from '../assets/diagrams/three-tier-uvr.svg';
import hexa8PipelineSvg from '../assets/diagrams/hexa8-fem-pipeline.svg';
import threePaneMergeSvg from '../assets/diagrams/three-pane-merge.svg';
import collaborationGovernanceSvg from '../assets/diagrams/collaboration-governance.svg';
import geometryExportPipelineSvg from '../assets/diagrams/geometry-export-pipeline.svg';
import ldrawEditorWorkflowSvg from '../assets/diagrams/ldraw-editor-workflow.svg';
import webworkerFirebaseSvg from '../assets/diagrams/webworker-firebase-architecture.svg';

export interface BlogVisualSpec {
  screenshot?: ImageMetadata;
  screenshotAlt?: Record<Locale, string>;
  diagram?: ImageMetadata;
  diagramAlt?: Record<Locale, string>;
}

export interface ResolvedBlogVisual {
  screenshot?: ImageMetadata;
  screenshotAlt?: string;
  diagram?: ImageMetadata;
  diagramAlt?: string;
}

export const BLOG_VISUALS: Record<string, BlogVisualSpec> = {
  '3-tier-uvr-uvl': {
    diagram: threeTierSvg,
    diagramAlt: {
      en: '3-tier UVR/UVL hierarchy: Product, Model, Version',
      de: '3-stufige UVR/UVL-Hierarchie: Produkt, Modell, Version',
      es: 'Jerarquía UVR/UVL de 3 niveles: Producto, Modelo, Versión',
      zh: '三层 UVR/UVL 层次结构：产品、模型、版本',
      fr: 'Hiérarchie UVR/UVL à 3 niveaux : Produit, Modèle, Version',
      ja: '3層 UVR/UVL 階層構造：Product・Model・Version',
      ar: 'التسلسل الهرمي UVR/UVL ثلاثي المستويات: المنتج (Product) والنموذج (Model) والإصدار (Version)',
    },
    screenshot: versionTreeImg,
    screenshotAlt: {
      en: 'Crossing-minimized version tree in CADdrive',
      de: 'Kreuzungsminimierter Versionsbaum in CADdrive',
      es: 'Árbol de versiones con cruces minimizados en CADdrive',
      zh: 'CADdrive 中的交叉最小化版本树',
      fr: 'Arbre de versions à croisements minimisés dans CADdrive',
      ja: 'CADdrive における交差最小化バージョンツリー',
      ar: 'شجرة الإصدارات ذات التقاطعات المُقلَّلة في CADdrive',
    },
  },
  'browser-hexa8-fem': {
    diagram: hexa8PipelineSvg,
    diagramAlt: {
      en: 'Browser HEXA8 FEM simulation pipeline',
      de: 'Browser-HEXA8-FEM-Pipeline',
      es: 'Flujo de simulación HEXA8 FEM en el navegador',
      zh: '浏览器端 HEXA8 有限元仿真流程',
      fr: 'Pipeline de simulation FEM HEXA8 dans le navigateur',
      ja: 'ブラウザ内 HEXA8 有限要素法（FEM）シミュレーションパイプライン',
      ar: 'مسار محاكاة HEXA8 FEM داخل المتصفح',
    },
    screenshot: femOverlayImg,
    screenshotAlt: {
      en: 'HEXA8 FEM von Mises stress overlay in Three.js',
      de: 'HEXA8-FEM-Von-Mises-Spannungs-Overlay in Three.js',
      es: 'Superposición de tensión de von Mises HEXA8 FEM en Three.js',
      zh: 'Three.js 中的 HEXA8 有限元冯·米塞斯应力叠加图',
      fr: 'Superposition des contraintes de von Mises HEXA8 FEM dans Three.js',
      ja: 'Three.js ビューポート上の HEXA8 FEM フォン・ミーゼス応力オーバーレイ',
      ar: 'تراكب إجهاد فون ميزس لمحاكاة HEXA8 FEM في Three.js',
    },
  },
  'operation-sequencing-merge': {
    diagram: threePaneMergeSvg,
    diagramAlt: {
      en: 'Operation-sequencing 3-pane merge workflow',
      de: 'Operationssequenz-3-Pane-Merge-Workflow',
      es: 'Flujo de fusión en 3 paneles mediante secuenciación de operaciones',
      zh: '基于操作序列的三窗格合并工作流',
      fr: 'Flux de fusion à 3 volets par séquençage d’opérations',
      ja: '操作シーケンスに基づく 3 ペインマージワークフロー',
      ar: 'سير عمل الدمج ثلاثي الأجزاء عبر تسلسل العمليات',
    },
    screenshot: threePaneMergeImg,
    screenshotAlt: {
      en: '3-Pane Operation-Sequencing Merge of two CADdrive branches',
      de: '3-Pane-Operationssequenz-Merge zweier CADdrive-Branches',
      es: 'Fusión en 3 paneles mediante secuenciación de operaciones de dos ramas de CADdrive',
      zh: 'CADdrive 两个分支的三窗格操作序列合并',
      fr: 'Fusion à 3 volets par séquençage d’opérations de deux branches CADdrive',
      ja: 'CADdrive の 2 ブランチに対する 3 ペイン操作シーケンスマージ',
      ar: 'دمج ثلاثي الأجزاء عبر تسلسل العمليات لفرعين في CADdrive',
    },
  },
  'incremental-cad-loading': {
    screenshot: editorUvrImg,
    screenshotAlt: {
      en: 'Incrementally loaded LDraw assembly in the CADdrive editor',
      de: 'Inkrementell geladene LDraw-Baugruppe im CADdrive-Editor',
      es: 'Ensamblaje LDraw cargado de forma incremental en el editor de CADdrive',
      zh: 'CADdrive 编辑器中增量加载的 LDraw 装配体',
      fr: 'Assemblage LDraw chargé de manière incrémentielle dans l’éditeur CADdrive',
      ja: 'CADdrive エディタでインクリメンタル読み込みされた LDraw アセンブリ',
      ar: 'تجميع LDraw مُحمَّل تدريجيًا في محرر CADdrive',
    },
  },
  'issue-tracking-milestones': {
    diagram: collaborationGovernanceSvg,
    diagramAlt: {
      en: 'Issue tracking, milestones, and team governance in CADdrive',
      de: 'Issue-Tracking, Meilensteine und Team-Governance in CADdrive',
      es: 'Seguimiento de incidencias, hitos y gobernanza de equipo en CADdrive',
      zh: 'CADdrive 中的问题跟踪、里程碑与团队治理',
      fr: 'Suivi des tickets, jalons et gouvernance d’équipe dans CADdrive',
      ja: 'CADdrive における課題管理・マイルストーン・チームガバナンス',
      ar: 'تتبع المشكلات والمعالم الرئيسية وحوكمة الفريق في CADdrive',
    },
    screenshot: collaborationIssuesImg,
    screenshotAlt: {
      en: 'CADdrive issue tracking and milestone planning alongside the 3D model',
      de: 'Issue-Tracking und Meilenstein-Planung in CADdrive direkt neben dem 3D-Modell',
      es: 'Seguimiento de incidencias y planificación de hitos en CADdrive junto al modelo 3D',
      zh: 'CADdrive 中与 3D 模型并排展示的问题跟踪与里程碑规划',
      fr: 'Suivi des tickets et planification des jalons dans CADdrive à côté du modèle 3D',
      ja: '3D モデルと並べて表示される CADdrive の課題管理とマイルストーン計画',
      ar: 'تتبع المشكلات وتخطيط المعالم الرئيسية في CADdrive بجانب النموذج ثلاثي الأبعاد',
    },
  },
  'open-geometry-export-pipeline': {
    diagram: geometryExportPipelineSvg,
    diagramAlt: {
      en: 'Open geometry export pipeline from LDraw to STL, glTF, and OpenCascade B-Rep',
      de: 'Offene Geometrie-Export-Pipeline von LDraw zu STL, glTF und OpenCascade B-Rep',
      es: 'Flujo abierto de exportación geométrica de LDraw a STL, glTF y OpenCascade B-Rep',
      zh: '从 LDraw 到 STL、glTF 与 OpenCascade B-Rep 的开放几何导出管线',
      fr: 'Pipeline ouvert d’export géométrique de LDraw vers STL, glTF et OpenCascade B-Rep',
      ja: 'LDraw から STL・glTF・OpenCascade B-Rep へのオープンジオメトリ出力パイプライン',
      ar: 'مسار التصدير الهندسي المفتوح من LDraw إلى STL وglTF وOpenCascade B-Rep',
    },
    screenshot: geometryExportImg,
    screenshotAlt: {
      en: 'Multi-format CAD geometry export dialog in CADdrive',
      de: 'Multi-Format-Exportdialog für CAD-Geometrie in CADdrive',
      es: 'Diálogo de exportación geométrica CAD multiformato en CADdrive',
      zh: 'CADdrive 中的多格式 CAD 几何导出界面',
      fr: 'Fenêtre d’export de géométrie CAO multiformat dans CADdrive',
      ja: 'CADdrive のマルチフォーマット CAD ジオメトリエクスポート画面',
      ar: 'نافذة تصدير الهندسة متعددة الصيغ في CADdrive',
    },
  },
  'zero-install-browser-cad': {
    diagram: webworkerFirebaseSvg,
    diagramAlt: {
      en: 'Zero-install browser CAD architecture with Web Workers and Firebase cloud sync',
      de: 'Zero-Install-Browser-CAD-Architektur mit Web Workern und Firebase-Cloud-Sync',
      es: 'Arquitectura CAD en navegador sin instalación con Web Workers y sincronización en Firebase',
      zh: '基于 Web Worker 与 Firebase 云同步的免安装浏览器 CAD 架构',
      fr: 'Architecture CAO sans installation dans le navigateur avec Web Workers et synchronisation Firebase',
      ja: 'Web Worker と Firebase クラウド同期によるインストール不要のブラウザ CAD アーキテクチャ',
      ar: 'بنية CAD داخل المتصفح دون تثبيت مع Web Workers ومزامنة Firebase السحابية',
    },
    screenshot: editorUvrImg,
    screenshotAlt: {
      en: 'Full CADdrive 3D workbench running directly in the browser',
      de: 'Vollständige CADdrive-3D-Workbench direkt im Browser',
      es: 'Banco de trabajo 3D completo de CADdrive ejecutándose directamente en el navegador',
      zh: '直接在浏览器中运行的完整 CADdrive 3D 工作台',
      fr: 'Atelier 3D complet de CADdrive exécuté directement dans le navigateur',
      ja: 'ブラウザ上で直接動作する CADdrive 3D ワークベンチ全体画面',
      ar: 'بيئة العمل ثلاثية الأبعاد الكاملة لـ CADdrive تعمل مباشرة في المتصفح',
    },
  },
  'modular-ldraw-assemblies': {
    diagram: ldrawEditorWorkflowSvg,
    diagramAlt: {
      en: 'Modular LDraw assembly workflow with submodels and grid snapping',
      de: 'Modularer LDraw-Baugruppen-Workflow mit Submodellen und Grid-Snapping',
      es: 'Flujo modular de ensamblaje LDraw con submodelos y ajuste a cuadrícula',
      zh: '包含子模型与网格吸附的模块化 LDraw 装配工作流',
      fr: 'Flux d’assemblage LDraw modulaire avec sous-modèles et magnétisme sur grille',
      ja: 'サブモデルとグリッドスナップを用いたモジュラー LDraw アセンブリワークフロー',
      ar: 'سير عمل تجميع LDraw المعياري مع النماذج الفرعية والمحاذاة على الشبكة',
    },
    screenshot: ldrawEditorImg,
    screenshotAlt: {
      en: 'Online 3D LDraw editor with submodel tree and part placement',
      de: 'Online-3D-LDraw-Editor mit Submodell-Baum und Bauteilplatzierung',
      es: 'Editor 3D LDraw en línea con árbol de submodelos y colocación de piezas',
      zh: '带有子模型树与零件定位的在线 3D LDraw 编辑器',
      fr: 'Éditeur 3D LDraw en ligne avec arborescence de sous-modèles et placement de pièces',
      ja: 'サブモデルツリーとパーツ配置を備えたオンライン 3D LDraw エディタ',
      ar: 'محرر LDraw ثلاثي الأبعاد عبر الإنترنت مع شجرة النماذج الفرعية ووضع القطع',
    },
  },
  'team-roles-and-governance': {
    diagram: collaborationGovernanceSvg,
    diagramAlt: {
      en: 'Project roles and access governance across collaborative CADdrive teams',
      de: 'Projektrollen und Zugriffs-Governance in kollaborativen CADdrive-Teams',
      es: 'Roles de proyecto y gobernanza de acceso en equipos colaborativos de CADdrive',
      zh: '协作 CADdrive 团队中的项目角色与访问治理',
      fr: 'Rôles de projet et gouvernance des accès dans les équipes collaboratives CADdrive',
      ja: '協調 CADdrive チームにおけるプロジェクトロールとアクセスガバナンス',
      ar: 'أدوار المشروع وحوكمة الوصول عبر فرق CADdrive التعاونية',
    },
    screenshot: collaborationIssuesImg,
    screenshotAlt: {
      en: 'Team member roles, permissions, and project activity in CADdrive',
      de: 'Teamrollen, Berechtigungen und Projektaktivität in CADdrive',
      es: 'Roles de equipo, permisos y actividad del proyecto en CADdrive',
      zh: 'CADdrive 中的团队成员角色、权限与项目动态',
      fr: 'Rôles des membres, permissions et activité du projet dans CADdrive',
      ja: 'CADdrive におけるチームメンバーのロール・権限・プロジェクトアクティビティ',
      ar: 'أدوار أعضاء الفريق والصلاحيات ونشاط المشروع في CADdrive',
    },
  },
};

export function getBlogVisual(postId: string, locale: Locale): ResolvedBlogVisual {
  const spec = BLOG_VISUALS[postId];
  if (!spec) return {};
  return {
    screenshot: spec.screenshot,
    screenshotAlt: spec.screenshotAlt?.[locale],
    diagram: spec.diagram,
    diagramAlt: spec.diagramAlt?.[locale],
  };
}
