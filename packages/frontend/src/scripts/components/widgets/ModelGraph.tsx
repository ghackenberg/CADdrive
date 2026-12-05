import * as React from 'react'

import { Group, Object3D } from 'three'

import { CADDRIVE_PART_MIME, formatPartMarkdown } from '../../functions/commentContent'
import { comparePath } from '../../functions/path'
import { formatModelGraphNodeName } from '../../functions/plainLabels'

import ObjectIcon from '/src/images/types/Object.png'
import GroupIcon from '/src/images/types/Group.png'
import LineIcon from '/src/images/types/Line.png'
import MeshIcon from '/src/images/types/Mesh.png'
import BoneIcon from '/src/images/types/Bone.png'
import CameraIcon from '/src/images/types/Camera.png'

const icons: {[key: string]: string} = {
    Object3D: ObjectIcon,
    Group: GroupIcon,
    LineSegments: LineIcon,
    Mesh: MeshIcon,
    SkinnedMesh: MeshIcon,
    Bone: BoneIcon,
    PerspectiveCamera: CameraIcon
}

export interface ModelGraphPartDragMeta {
    productId: string
    versionId: string
    versionLabel?: string
}

const NodeItem = (props: {
    path: string
    object: Object3D
    highlighted?: string[]
    marked?: string[]
    selected?: string[]
    partDragMeta?: ModelGraphPartDragMeta
    onPartDragStart?: (object: Object3D, path: string, event: React.DragEvent<HTMLAnchorElement>) => void
    over?: (object: Object3D) => void
    out?: (object: Object3D) => void
    click?: (object: Object3D) => void
}) => {
    const path = props.path
    const object = props.object

    const over = props.over || function() {/*empty*/}
    const out = props.out || function() {/*empty*/}
    const click = props.click || function() {/*empty*/}

    const highlighted = (props.highlighted || []).filter(prefix => comparePath(prefix, path)).length != 0
    const marked = (props.marked || []).filter(prefix => comparePath(prefix, path)).length != 0
    const selected = (props.selected || []).filter(prefix => comparePath(prefix, path)).length != 0

    const classes = [highlighted && 'highlighted', marked && 'marked', selected && 'selected'].filter(v => !!v).join(' ')
    const canDragPart = Boolean(props.partDragMeta || props.onPartDragStart)

    const handleDragStart = (event: React.DragEvent<HTMLAnchorElement>) => {
        if (!canDragPart) {
            return
        }
        event.stopPropagation()
        const displayName = formatModelGraphNodeName(object.name) || object.name || 'Model'
        if (props.partDragMeta && event.dataTransfer) {
            const payload = {
                productId: props.partDragMeta.productId,
                versionId: props.partDragMeta.versionId,
                objectPath: path,
                objectName: displayName,
                display: 'inline' as const,
                ...(props.partDragMeta.versionLabel ? { versionLabel: props.partDragMeta.versionLabel } : {})
            }
            event.dataTransfer.effectAllowed = 'copy'
            event.dataTransfer.setData(CADDRIVE_PART_MIME, JSON.stringify(payload))
            event.dataTransfer.setData('text/plain', formatPartMarkdown(payload))
        }
        props.onPartDragStart?.(object, path, event)
    }

    return (
        <div>
            <a
                onMouseOver={() => over(object)}
                onMouseOut={() => out(object)}
                onClick={() => click(object)}
                draggable={canDragPart || undefined}
                onDragStart={canDragPart ? handleDragStart : undefined}
                className={classes}
            >
                <img src={icons[object.type]} className='icon small'/>
                {object.name ? (
                    <span>{formatModelGraphNodeName(object.name)}</span>
                ) : (
                    object.parent && object.parent.type != "Scene" && !object.parent.userData?.['isModelAnchor'] ? (
                        <em>Anonymous</em>
                    ) : (
                        <span>Model</span>
                    )
                )}
            </a>
            <NodeList
                path={path}
                list={props.object.children}
                highlighted={props.highlighted}
                marked={props.marked}
                selected={props.selected}
                partDragMeta={props.partDragMeta}
                onPartDragStart={props.onPartDragStart}
                over={props.over}
                out={props.out}
                click={props.click}
            />
        </div>
    )
}

const NodeList = (props: {
    path: string
    list: Object3D[]
    highlighted?: string[]
    marked?: string[]
    selected?: string[]
    partDragMeta?: ModelGraphPartDragMeta
    onPartDragStart?: (object: Object3D, path: string, event: React.DragEvent<HTMLAnchorElement>) => void
    over?: (object: Object3D) => void
    out?: (object: Object3D) => void
    click?: (object: Object3D) => void
}) => {
    const path = props.path
    return (
        <div>
            <ul>
                {props.list
                    .map((child, originalIndex) => ({ child, originalIndex }))
                    .filter(({ child }) => !!child.name)
                    .map(({ child, originalIndex }) => (
                        <li key={originalIndex}>
                            <NodeItem
                                path={`${path}-${originalIndex}`}
                                object={child}
                                highlighted={props.highlighted}
                                marked={props.marked}
                                selected={props.selected}
                                partDragMeta={props.partDragMeta}
                                onPartDragStart={props.onPartDragStart}
                                over={props.over}
                                out={props.out}
                                click={props.click}
                            />
                        </li>
                    ))}
            </ul>
        </div>
    )
}

export const ModelGraph = (props: {
    model: Group
    highlighted?: string[]
    marked?: string[]
    selected?: string[]
    partDragMeta?: ModelGraphPartDragMeta
    onPartDragStart?: (object: Object3D, path: string, event: React.DragEvent<HTMLAnchorElement>) => void
    over?: (object: Object3D) => void
    out?: (object: Object3D) => void
    click?: (object: Object3D) => void
}) => {
    return (
        <div className="widget model_graph">
            <NodeItem
                path='0'
                object={props.model}
                highlighted={props.highlighted}
                marked={props.marked}
                selected={props.selected}
                partDragMeta={props.partDragMeta}
                onPartDragStart={props.onPartDragStart}
                over={props.over}
                out={props.out}
                click={props.click}
            />
        </div>
    )
}