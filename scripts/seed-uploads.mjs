/* eslint-env node */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const repoRoot = path.resolve(__dirname, '..')
const req = createRequire(import.meta.url)

const sqlite3 = req('sqlite3')
const Jimp = req('jimp')
const { BlobWriter, TextReader, Uint8ArrayReader, ZipWriter } = req('@zip.js/zip.js')

const DB_PATH = path.join(repoRoot, 'database.sqlite')
const UPLOADS_DIR = path.join(repoRoot, 'packages', 'backend', 'uploads')
const ASSETS_MODELS_DIR = path.join(repoRoot, 'packages', 'backend', 'assets', 'ldraw', 'models')

function queryAll(db, sql) {
    return new Promise((resolve, reject) => {
        db.all(sql, (err, rows) => {
            if (err) {
                reject(err)
            } else {
                resolve(rows)
            }
        })
    })
}

function buildProgressiveCarModels(carText) {
    const lines = carText.split(/\r?\n/)
    const header = []
    const steps = []
    let currentStep = []
    let inHeader = true

    for (const line of lines) {
        if (inHeader) {
            if (/^\s*1\s+/.test(line)) {
                inHeader = false
                currentStep.push(line)
            } else {
                header.push(line)
            }
            continue
        }
        currentStep.push(line)
        if (/^\s*0\s+STEP\b/i.test(line)) {
            steps.push(currentStep)
            currentStep = []
        }
    }
    if (currentStep.some(l => l.trim().length > 0)) {
        steps.push(currentStep)
    }

    const totalSteps = steps.length
    const checkpoints = [
        Math.max(1, Math.ceil(totalSteps * 0.25)),
        Math.max(2, Math.ceil(totalSteps * 0.38)),
        Math.max(3, Math.ceil(totalSteps * 0.5)),
        Math.max(4, Math.ceil(totalSteps * 0.65)),
        Math.max(5, Math.ceil(totalSteps * 0.8)),
        totalSteps
    ]

    return checkpoints.map((count, idx) => {
        if (idx === checkpoints.length - 1) {
            return carText
        }
        return [...header, ...steps.slice(0, count).flat()].join('\n') + '\n'
    })
}

function buildDemoMpd(carText, pyramidText) {
    const stripHeaders = text => text
        .split(/\r?\n/)
        .filter(line => !/^\s*0\s+(Name:|Author:|!LDRAW_ORG)/i.test(line))
        .join('\n')

    return [
        '0 FILE main.ldr',
        '0 Name: main.ldr',
        '0 Author: CADdrive Seed',
        stripHeaders(carText).trimEnd(),
        '1 14 140 0 0 1 0 0 0 1 0 0 0 1 sub_pyramid.ldr',
        '0 NOFILE',
        '',
        '0 FILE sub_pyramid.ldr',
        '0 Name: sub_pyramid.ldr',
        stripHeaders(pyramidText).trimEnd(),
        '0 NOFILE',
        ''
    ].join('\n')
}

function buildStepBox(label, sx = 20, sy = 14, sz = 10) {
    return `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('CADdrive Seed Box ${label}'),'2;1');
FILE_NAME('${label}.stp','2026-01-01T00:00:00',('CADdrive'),('CADdrive'),'CADdrive','CADdrive','');
FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));
ENDSEC;
DATA;
#10=APPLICATION_CONTEXT('automotive design');
#11=APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,#10);
#12=PRODUCT_CONTEXT('',#10,'mechanical');
#13=PRODUCT('${label}','${label}','',(#12));
#14=PRODUCT_DEFINITION_FORMATION('','',#13);
#15=PRODUCT_DEFINITION_CONTEXT('part definition',#10,'design');
#16=PRODUCT_DEFINITION('design','',#14,#15);
#17=PRODUCT_DEFINITION_SHAPE('','',#16);
#18=(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.));
#19=(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.));
#20=(NAMED_UNIT(*)SI_UNIT($,.STERADIAN.)SOLID_ANGLE_UNIT());
#21=UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-07),#18,'distance_accuracy_value','confusion accuracy');
#22=(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((#21))GLOBAL_UNIT_ASSIGNED_CONTEXT((#18,#19,#20))REPRESENTATION_CONTEXT('Context #1','3D Context with UNIT and UNCERTAINTY'));
#23=CARTESIAN_POINT('',(0.,0.,0.));
#24=DIRECTION('',(0.,0.,1.));
#25=DIRECTION('',(1.,0.,0.));
#26=AXIS2_PLACEMENT_3D('',#23,#24,#25);
#27=SHAPE_REPRESENTATION('',(#26,#30),#22);
#28=ADVANCED_BREP_SHAPE_REPRESENTATION('',(#30),#22);
#29=SHAPE_DEFINITION_REPRESENTATION(#17,#28);
#30=MANIFOLD_SOLID_BREP('${label}',#31);
#31=CLOSED_SHELL('',(#40,#50,#60,#70,#80,#90));
#101=CARTESIAN_POINT('',(0.,0.,0.));
#102=CARTESIAN_POINT('',(${sx}.,0.,0.));
#103=CARTESIAN_POINT('',(${sx}.,${sy}.,0.));
#104=CARTESIAN_POINT('',(0.,${sy}.,0.));
#105=CARTESIAN_POINT('',(0.,0.,${sz}.));
#106=CARTESIAN_POINT('',(${sx}.,0.,${sz}.));
#107=CARTESIAN_POINT('',(${sx}.,${sy}.,${sz}.));
#108=CARTESIAN_POINT('',(0.,${sy}.,${sz}.));
#111=VERTEX_POINT('',#101);
#112=VERTEX_POINT('',#102);
#113=VERTEX_POINT('',#103);
#114=VERTEX_POINT('',#104);
#115=VERTEX_POINT('',#105);
#116=VERTEX_POINT('',#106);
#117=VERTEX_POINT('',#107);
#118=VERTEX_POINT('',#108);
#121=DIRECTION('',(1.,0.,0.));
#122=DIRECTION('',(0.,1.,0.));
#123=DIRECTION('',(0.,0.,1.));
#124=DIRECTION('',(-1.,0.,0.));
#125=DIRECTION('',(0.,-1.,0.));
#126=DIRECTION('',(0.,0.,-1.));
#131=VECTOR('',#121,1.);
#132=VECTOR('',#122,1.);
#133=VECTOR('',#123,1.);
#134=VECTOR('',#124,1.);
#135=VECTOR('',#125,1.);
#136=VECTOR('',#126,1.);
#141=LINE('',#101,#131);
#142=LINE('',#102,#132);
#143=LINE('',#104,#131);
#144=LINE('',#101,#132);
#145=LINE('',#105,#131);
#146=LINE('',#106,#132);
#147=LINE('',#108,#131);
#148=LINE('',#105,#132);
#149=LINE('',#101,#133);
#150=LINE('',#102,#133);
#151=LINE('',#103,#133);
#152=LINE('',#104,#133);
#161=EDGE_CURVE('',#111,#112,#141,.T.);
#162=EDGE_CURVE('',#112,#113,#142,.T.);
#163=EDGE_CURVE('',#114,#113,#143,.T.);
#164=EDGE_CURVE('',#111,#114,#144,.T.);
#165=EDGE_CURVE('',#115,#116,#145,.T.);
#166=EDGE_CURVE('',#116,#117,#146,.T.);
#167=EDGE_CURVE('',#118,#117,#147,.T.);
#168=EDGE_CURVE('',#115,#118,#148,.T.);
#169=EDGE_CURVE('',#111,#115,#149,.T.);
#170=EDGE_CURVE('',#112,#116,#150,.T.);
#171=EDGE_CURVE('',#113,#117,#151,.T.);
#172=EDGE_CURVE('',#114,#118,#152,.T.);
#40=ADVANCED_FACE('',(#41),#42,.F.);
#41=FACE_OUTER_BOUND('',#43,.T.);
#42=PLANE('',#44);
#43=EDGE_LOOP('',(#401,#402,#403,#404));
#44=AXIS2_PLACEMENT_3D('',#101,#123,#121);
#401=ORIENTED_EDGE('',*,*,#161,.T.);
#402=ORIENTED_EDGE('',*,*,#162,.T.);
#403=ORIENTED_EDGE('',*,*,#163,.F.);
#404=ORIENTED_EDGE('',*,*,#164,.F.);
#50=ADVANCED_FACE('',(#51),#52,.T.);
#51=FACE_OUTER_BOUND('',#53,.T.);
#52=PLANE('',#54);
#53=EDGE_LOOP('',(#501,#502,#503,#504));
#54=AXIS2_PLACEMENT_3D('',#105,#123,#121);
#501=ORIENTED_EDGE('',*,*,#165,.T.);
#502=ORIENTED_EDGE('',*,*,#166,.T.);
#503=ORIENTED_EDGE('',*,*,#167,.F.);
#504=ORIENTED_EDGE('',*,*,#168,.F.);
#60=ADVANCED_FACE('',(#61),#62,.F.);
#61=FACE_OUTER_BOUND('',#63,.T.);
#62=PLANE('',#64);
#63=EDGE_LOOP('',(#601,#602,#603,#604));
#64=AXIS2_PLACEMENT_3D('',#101,#122,#121);
#601=ORIENTED_EDGE('',*,*,#161,.T.);
#602=ORIENTED_EDGE('',*,*,#170,.T.);
#603=ORIENTED_EDGE('',*,*,#165,.F.);
#604=ORIENTED_EDGE('',*,*,#169,.F.);
#70=ADVANCED_FACE('',(#71),#72,.T.);
#71=FACE_OUTER_BOUND('',#73,.T.);
#72=PLANE('',#74);
#73=EDGE_LOOP('',(#701,#702,#703,#704));
#74=AXIS2_PLACEMENT_3D('',#104,#122,#121);
#701=ORIENTED_EDGE('',*,*,#163,.T.);
#702=ORIENTED_EDGE('',*,*,#171,.T.);
#703=ORIENTED_EDGE('',*,*,#167,.F.);
#704=ORIENTED_EDGE('',*,*,#172,.F.);
#80=ADVANCED_FACE('',(#81),#82,.F.);
#81=FACE_OUTER_BOUND('',#83,.T.);
#82=PLANE('',#84);
#83=EDGE_LOOP('',(#801,#802,#803,#804));
#84=AXIS2_PLACEMENT_3D('',#101,#121,#123);
#801=ORIENTED_EDGE('',*,*,#164,.T.);
#802=ORIENTED_EDGE('',*,*,#172,.T.);
#803=ORIENTED_EDGE('',*,*,#168,.F.);
#804=ORIENTED_EDGE('',*,*,#169,.F.);
#90=ADVANCED_FACE('',(#91),#92,.T.);
#91=FACE_OUTER_BOUND('',#93,.T.);
#92=PLANE('',#94);
#93=EDGE_LOOP('',(#901,#902,#903,#904));
#94=AXIS2_PLACEMENT_3D('',#102,#121,#123);
#901=ORIENTED_EDGE('',*,*,#162,.T.);
#902=ORIENTED_EDGE('',*,*,#171,.T.);
#903=ORIENTED_EDGE('',*,*,#166,.F.);
#904=ORIENTED_EDGE('',*,*,#170,.F.);
ENDSEC;
END-ISO-10303-21;
`
}

function buildBrepBox(sx = 10, sy = 10, sz = 10) {
    return `DBRep_DrawableShape

CASCADE Topology V1, (c) Matra-Datavision
Locations 0
Curve2ds 24
1 0 0 1 0 
1 0 0 1 0 
1 ${sz} 0 0 -1 
1 0 0 0 1 
1 0 -${sy} 1 0 
1 0 0 1 0 
1 0 0 0 -1 
1 0 0 0 1 
1 0 0 1 0 
1 0 ${sx} 1 0 
1 ${sz} 0 0 -1 
1 ${sx} 0 0 1 
1 0 -${sy} 1 0 
1 0 ${sx} 1 0 
1 0 0 0 -1 
1 ${sx} 0 0 1 
1 0 0 0 1 
1 0 0 1 0 
1 ${sz} 0 0 1 
1 0 0 1 0 
1 0 0 0 1 
1 0 ${sy} 1 0 
1 ${sz} 0 0 1 
1 0 ${sy} 1 0 
Curves 12
1 0 0 0 0 0 1 
1 0 0 ${sz} 0 1 0 
1 0 ${sy} 0 0 0 1 
1 0 0 0 0 1 0 
1 ${sx} 0 0 0 0 1 
1 ${sx} 0 ${sz} 0 1 0 
1 ${sx} ${sy} 0 0 0 1 
1 ${sx} 0 0 0 1 0 
1 0 0 0 1 0 -0 
1 0 0 ${sz} 1 0 -0 
1 0 ${sy} 0 1 0 -0 
1 0 ${sy} ${sz} 1 0 -0 
Polygon3D 0
PolygonOnTriangulations 0
Surfaces 6
1 0 0 0 1 0 -0 0 0 1 0 -1 0 
1 0 0 0 -0 1 0 0 0 1 1 0 -0 
1 0 0 ${sz} 0 0 1 1 0 -0 -0 1 0 
1 0 ${sy} 0 -0 1 0 0 0 1 1 0 -0 
1 0 0 0 0 0 1 1 0 -0 -0 1 0 
1 ${sx} 0 0 1 0 -0 0 0 1 0 -1 0 
Triangulations 0

TShapes 34
Ve
1e-07
0 0 ${sz}
0 0

0101101
*
Ve
1e-07
0 0 0
0 0

0101101
*
Ed
 1e-07 1 1 0
1  1 0 0 ${sz}
2  1 1 0 0 ${sz}
2  2 2 0 0 ${sz}
0

0101000
-34 0 +33 0 *
Ve
1e-07
0 ${sy} ${sz}
0 0

0101101
*
Ed
 1e-07 1 1 0
1  2 0 0 ${sy}
2  3 1 0 0 ${sy}
2  4 3 0 0 ${sy}
0

0101000
-31 0 +34 0 *
Ve
1e-07
0 ${sy} 0
0 0

0101101
*
Ed
 1e-07 1 1 0
1  3 0 0 ${sz}
2  5 1 0 0 ${sz}
2  6 4 0 0 ${sz}
0

0101000
-31 0 +29 0 *
Ed
 1e-07 1 1 0
1  4 0 0 ${sy}
2  7 1 0 0 ${sy}
2  8 5 0 0 ${sy}
0

0101000
-29 0 +33 0 *
Wi

0101100
-32 0 -30 0 +28 0 +27 0 *
Fa
0  1e-07 1 0

0111000
+26 0 *
Ve
1e-07
${sx} 0 ${sz}
0 0

0101101
*
Ve
1e-07
${sx} 0 0
0 0

0101101
*
Ed
 1e-07 1 1 0
1  5 0 0 ${sz}
2  9 6 0 0 ${sz}
2  10 2 0 0 ${sz}
0

0101000
-24 0 +23 0 *
Ve
1e-07
${sx} ${sy} ${sz}
0 0

0101101
*
Ed
 1e-07 1 1 0
1  6 0 0 ${sy}
2  11 6 0 0 ${sy}
2  12 3 0 0 ${sy}
0

0101000
-21 0 +24 0 *
Ve
1e-07
${sx} ${sy} 0
0 0

0101101
*
Ed
 1e-07 1 1 0
1  7 0 0 ${sz}
2  13 6 0 0 ${sz}
2  14 4 0 0 ${sz}
0

0101000
-21 0 +19 0 *
Ed
 1e-07 1 1 0
1  8 0 0 ${sy}
2  15 6 0 0 ${sy}
2  16 5 0 0 ${sy}
0

0101000
-19 0 +23 0 *
Wi

0101100
-22 0 -20 0 +18 0 +17 0 *
Fa
0  1e-07 6 0

0111000
+16 0 *
Ed
 1e-07 1 1 0
1  9 0 0 ${sx}
2  17 2 0 0 ${sx}
2  18 5 0 0 ${sx}
0

0101000
-23 0 +33 0 *
Ed
 1e-07 1 1 0
1  10 0 0 ${sx}
2  19 2 0 0 ${sx}
2  20 3 0 0 ${sx}
0

0101000
-24 0 +34 0 *
Wi

0101100
-14 0 -22 0 +13 0 +32 0 *
Fa
0  1e-07 2 0

0111000
+12 0 *
Ed
 1e-07 1 1 0
1  11 0 0 ${sx}
2  21 4 0 0 ${sx}
2  22 5 0 0 ${sx}
0

0101000
-19 0 +29 0 *
Ed
 1e-07 1 1 0
1  12 0 0 ${sx}
2  23 4 0 0 ${sx}
2  24 3 0 0 ${sx}
0

0101000
-21 0 +31 0 *
Wi

0101100
-10 0 -18 0 +9 0 +28 0 *
Fa
0  1e-07 4 0

0111000
+8 0 *
Wi

0101100
-27 0 -10 0 +17 0 +14 0 *
Fa
0  1e-07 5 0

0111000
+6 0 *
Wi

0101100
-30 0 -9 0 +20 0 +13 0 *
Fa
0  1e-07 3 0

0111000
+4 0 *
Sh

0101100
-25 0 +15 0 -11 0 +7 0 -5 0 +3 0 *
So

1100000
+2 0 *

+1 0 
`
}

async function buildFcstdZip(label, sx, sy, sz, rgb = [255, 140, 40]) {
    const docXml = `<?xml version="1.0" encoding="utf-8"?>
<Document SchemaVersion="4" ProgramVersion="0.21">
  <Properties Count="1">
    <Property name="Label" type="App::PropertyString">
      <String value="${label}"/>
    </Property>
  </Properties>
  <Objects Count="1">
    <Object type="Part::Box" name="Box"/>
  </Objects>
  <ObjectData Count="1">
    <Object name="Box">
      <Properties Count="3">
        <Property name="Label" type="App::PropertyString">
          <String value="${label}"/>
        </Property>
        <Property name="Visibility" type="App::PropertyBool">
          <Bool value="true"/>
        </Property>
        <Property name="Shape" type="Part::PropertyPartShape">
          <Part file="PartShape.brp"/>
        </Property>
      </Properties>
    </Object>
  </ObjectData>
</Document>
`
    const guiXml = `<?xml version="1.0" encoding="utf-8"?>
<Document SchemaVersion="1">
  <ViewProviderData Count="1">
    <ViewProvider name="Box">
      <Properties Count="1">
        <Property name="DiffuseColor" type="App::PropertyColorList">
          <ColorList file="DiffuseColor"/>
        </Property>
      </Properties>
    </ViewProvider>
  </ViewProviderData>
</Document>
`
    const diffuse = new Uint8Array([
        0, 0, 0, 1,
        255, rgb[2], rgb[1], rgb[0]
    ])
    const brepText = buildBrepBox(sx, sy, sz)

    const blobWriter = new BlobWriter()
    const zipWriter = new ZipWriter(blobWriter)
    await zipWriter.add('Document.xml', new TextReader(docXml))
    await zipWriter.add('GuiDocument.xml', new TextReader(guiXml))
    await zipWriter.add('DiffuseColor', new Uint8ArrayReader(diffuse))
    await zipWriter.add('PartShape.brp', new TextReader(brepText))
    await zipWriter.close()
    const blob = await blobWriter.getData()
    return Buffer.from(await blob.arrayBuffer())
}

async function renderCadPreviewPng(outPath, fillHex = 0xea8c28ff, shadeHex = 0xc26c14ff, topHex = 0xffb35cff) {
    const size = 512
    const image = await new Jimp(size, size, 0x00000000)

    const drawLine = (x0, y0, x1, y1, color, thickness = 3) => {
        const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2
        for (let i = 0; i <= steps; i++) {
            const t = steps === 0 ? 0 : i / steps
            const x = Math.round(x0 + (x1 - x0) * t)
            const y = Math.round(y0 + (y1 - y0) * t)
            for (let dx = -Math.floor(thickness / 2); dx <= Math.floor(thickness / 2); dx++) {
                for (let dy = -Math.floor(thickness / 2); dy <= Math.floor(thickness / 2); dy++) {
                    const px = x + dx
                    const py = y + dy
                    if (px >= 0 && px < size && py >= 0 && py < size) {
                        image.setPixelColor(color, px, py)
                    }
                }
            }
        }
    }

    const pointInPoly = (px, py, poly) => {
        let inside = false
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
            const xi = poly[i][0], yi = poly[i][1]
            const xj = poly[j][0], yj = poly[j][1]
            const intersect = ((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / ((yj - yi) || 1e-9) + xi)
            if (intersect) inside = !inside
        }
        return inside
    }

    const fillPoly = (poly, color) => {
        const xs = poly.map(p => p[0])
        const ys = poly.map(p => p[1])
        const minX = Math.max(0, Math.floor(Math.min(...xs)))
        const maxX = Math.min(size - 1, Math.ceil(Math.max(...xs)))
        const minY = Math.max(0, Math.floor(Math.min(...ys)))
        const maxY = Math.min(size - 1, Math.ceil(Math.max(...ys)))
        for (let y = minY; y <= maxY; y++) {
            for (let x = minX; x <= maxX; x++) {
                if (pointInPoly(x + 0.5, y + 0.5, poly)) {
                    image.setPixelColor(color, x, y)
                }
            }
        }
    }

    const top = [[256, 76], [426, 174], [256, 272], [86, 174]]
    const left = [[86, 174], [256, 272], [256, 444], [86, 346]]
    const right = [[426, 174], [426, 346], [256, 444], [256, 272]]

    fillPoly(left, fillHex)
    fillPoly(right, shadeHex)
    fillPoly(top, topHex)

    const edge = 0x1f2937ff
    for (const poly of [top, left, right]) {
        for (let i = 0; i < poly.length; i++) {
            const a = poly[i]
            const b = poly[(i + 1) % poly.length]
            drawLine(a[0], a[1], b[0], b[1], edge, 3)
        }
    }

    await image.writeAsync(outPath)
}

async function main() {
    const force = process.argv.includes('--force')
    if (!existsSync(DB_PATH)) {
        console.error('[seed-uploads] database.sqlite not found at', DB_PATH)
        process.exit(1)
    }

    mkdirSync(UPLOADS_DIR, { recursive: true })

    const carText = readFileSync(path.join(ASSETS_MODELS_DIR, 'car.ldr'), 'utf-8')
    const pyramidText = readFileSync(path.join(ASSETS_MODELS_DIR, 'pyramid.ldr'), 'utf-8')
    const carStages = buildProgressiveCarModels(carText)
    const demoMpd = buildDemoMpd(carText, pyramidText)

    const db = new sqlite3.Database(DB_PATH)
    const versions = await queryAll(
        db,
        'SELECT productId, versionId, major, minor, patch, modelType, imageType FROM version_entity WHERE deleted IS NULL ORDER BY productId, created ASC'
    )
    db.close()

    const perProductLdrIndex = new Map()
    const perProductCadIndex = new Map()
    let writtenModels = 0
    let writtenImages = 0

    for (const v of versions) {
        const modelPath = path.join(UPLOADS_DIR, `${v.versionId}.${v.modelType}`)
        if (force || !existsSync(modelPath)) {
            if (v.modelType === 'ldr') {
                const idx = perProductLdrIndex.get(v.productId) ?? 0
                perProductLdrIndex.set(v.productId, idx + 1)
                if (v.productId === '4EN1_I59v') {
                    writeFileSync(modelPath, carStages[Math.min(idx, carStages.length - 1)], 'utf-8')
                } else {
                    writeFileSync(modelPath, idx % 2 === 0 ? pyramidText : carText, 'utf-8')
                }
                writtenModels++
            } else if (v.modelType === 'mpd') {
                writeFileSync(modelPath, demoMpd, 'utf-8')
                writtenModels++
            } else if (v.modelType === 'stp' || v.modelType === 'step') {
                const idx = perProductCadIndex.get(v.productId) ?? 0
                perProductCadIndex.set(v.productId, idx + 1)
                const scale = 15 + idx * 5
                writeFileSync(modelPath, buildStepBox(v.versionId, scale, 14, 10), 'utf-8')
                writtenModels++
            } else if (v.modelType === 'FCStd') {
                const idx = perProductCadIndex.get(v.productId) ?? 0
                perProductCadIndex.set(v.productId, idx + 1)
                const colors = [
                    [234, 140, 40],
                    [59, 130, 246],
                    [16, 185, 129],
                    [239, 68, 68]
                ]
                const zipBuf = await buildFcstdZip(
                    `${v.major}.${v.minor}.${v.patch}`,
                    10 + idx * 4,
                    10 + idx * 2,
                    8 + idx * 3,
                    colors[idx % colors.length]
                )
                writeFileSync(modelPath, zipBuf)
                writtenModels++
            }
        }

        const pngPath = path.join(UPLOADS_DIR, `${v.versionId}.png`)
        if ((v.modelType === 'stp' || v.modelType === 'step' || v.modelType === 'FCStd') && (force || !existsSync(pngPath))) {
            const palette = v.modelType === 'FCStd'
                ? [0x3b82f6ff, 0x1d4ed8ff, 0x93c5fdff]
                : [0xea8c28ff, 0xc26c14ff, 0xffb35cff]
            await renderCadPreviewPng(pngPath, ...palette)
            writtenImages++
        }
    }

    console.log(`[seed-uploads] Checked ${versions.length} active versions; wrote ${writtenModels} model(s) and ${writtenImages} CAD preview PNG(s).`)
}

main().catch(err => {
    console.error('[seed-uploads] Error:', err)
    process.exit(1)
})
