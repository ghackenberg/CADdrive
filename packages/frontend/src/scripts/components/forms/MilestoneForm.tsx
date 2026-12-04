import * as React from 'react'

import { MilestoneClient } from 'productboard-client'
import { MemberRead, MilestoneRead, UserRead } from 'productboard-common'

import { ConflictIcon } from '../icons/EditorIcons'

function padTwo(value: number): string {
    return value < 10 ? `0${value}` : `${value}`
}

export function formatDatetimeLocalValue(date: Date): string {
    const valid = Number.isNaN(date.getTime()) ? new Date() : date
    return `${valid.getFullYear()}-${padTwo(valid.getMonth() + 1)}-${padTwo(valid.getDate())}T${padTwo(valid.getHours())}:${padTwo(valid.getMinutes())}`
}

export function parseDatetimeLocalValue(raw: string): Date | undefined {
    if (!raw) {
        return undefined
    }
    const parsed = new Date(raw)
    return Number.isNaN(parsed.getTime()) ? undefined : parsed
}

export interface UseMilestoneFormOptions {
    productId: string
    milestoneId: string
    milestone?: MilestoneRead
    members?: MemberRead[]
    contextUser?: UserRead | null
    onSaved: (savedMilestone: MilestoneRead, isNew: boolean) => void
}

export function useMilestoneForm({
    productId,
    milestoneId,
    milestone,
    members,
    contextUser,
    onSaved
}: UseMilestoneFormOptions) {
    const isNew = milestoneId === 'new'
    const [label, setLabel] = React.useState(milestone?.label || '')
    const [start, setStart] = React.useState<Date>(() => (
        milestone ? new Date(milestone.start) : new Date()
    ))
    const [end, setEnd] = React.useState<Date>(() => (
        milestone ? new Date(milestone.end) : new Date(Date.now() + 1000 * 60 * 60 * 24 * 14)
    ))
    const [isSaving, setIsSaving] = React.useState(false)
    const [errorMessage, setErrorMessage] = React.useState<string>()

    React.useEffect(() => {
        if (milestone) {
            setLabel(milestone.label || '')
            setStart(new Date(milestone.start))
            setEnd(new Date(milestone.end))
        } else if (isNew) {
            setLabel('')
            setStart(new Date())
            setEnd(new Date(Date.now() + 1000 * 60 * 60 * 24 * 14))
        }
        setErrorMessage(undefined)
    }, [milestone, isNew])

    const isManager = Boolean(
        contextUser && members && members.some(member => member.userId === contextUser.userId && member.role === 'manager')
    )
    const canSave = Boolean(contextUser && (contextUser.admin || isManager))
    const saveDisabledReason = !contextUser
        ? 'requires login'
        : (!canSave ? 'requires role' : undefined)

    const dateRangeError = start.getTime() >= end.getTime()
        ? 'Start date must be before end date.'
        : undefined

    const handleSubmit = React.useCallback(async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        if (!canSave || isSaving || dateRangeError) {
            return
        }
        const trimmedLabel = label.trim()
        if (!trimmedLabel) {
            setErrorMessage('Please enter a milestone name.')
            return
        }
        setIsSaving(true)
        setErrorMessage(undefined)
        try {
            if (isNew) {
                const created = await MilestoneClient.addMilestone(productId, {
                    label: trimmedLabel,
                    start: start.getTime(),
                    end: end.getTime()
                })
                onSaved(created, true)
            } else {
                const updated = await MilestoneClient.updateMilestone(productId, milestoneId, {
                    label: trimmedLabel,
                    start: start.getTime(),
                    end: end.getTime()
                })
                onSaved(updated, false)
            }
        } catch (err) {
            setErrorMessage(err instanceof Error ? err.message : 'Could not save milestone.')
            setIsSaving(false)
        }
    }, [canSave, isSaving, dateRangeError, label, isNew, productId, milestoneId, start, end, onSaved])

    return {
        isNew,
        label,
        setLabel,
        start,
        setStart,
        end,
        setEnd,
        isSaving,
        errorMessage,
        dateRangeError,
        canSave,
        saveDisabledReason,
        handleSubmit
    }
}

export interface MilestoneFormProps {
    label: string
    onLabelChange: (value: string) => void
    start: Date
    onStartChange: (value: Date) => void
    end: Date
    onEndChange: (value: Date) => void
    canSave: boolean
    busy?: boolean
    dateRangeError?: string
    errorMessage?: string
    labelInputRef?: React.RefObject<HTMLInputElement>
    burndownPreview?: React.ReactNode
}

export const MilestoneForm: React.FC<MilestoneFormProps> = ({
    label,
    onLabelChange,
    start,
    onStartChange,
    end,
    onEndChange,
    canSave,
    busy = false,
    dateRangeError,
    errorMessage,
    labelInputRef,
    burndownPreview
}) => {
    const disabled = !canSave || busy
    const visibleError = dateRangeError || errorMessage

    return (
        <div className='app-modal-fields'>
            <div className='app-modal-field'>
                <label htmlFor='modal-milestone-label'>Name</label>
                <input
                    id='modal-milestone-label'
                    ref={labelInputRef}
                    type='text'
                    className='app-modal-input'
                    placeholder='e.g. Alpha v0.2'
                    required={true}
                    disabled={disabled}
                    value={label}
                    onChange={event => onLabelChange(event.currentTarget.value)}
                />
            </div>

            <div className='app-modal-grid-2'>
                <div className='app-modal-field'>
                    <label htmlFor='modal-milestone-start'>Start</label>
                    <input
                        id='modal-milestone-start'
                        type='datetime-local'
                        className='app-modal-input'
                        required={true}
                        disabled={disabled}
                        value={formatDatetimeLocalValue(start)}
                        onChange={event => {
                            const parsed = parseDatetimeLocalValue(event.currentTarget.value)
                            if (parsed) {
                                onStartChange(parsed)
                            }
                        }}
                    />
                </div>

                <div className='app-modal-field'>
                    <label htmlFor='modal-milestone-end'>End</label>
                    <input
                        id='modal-milestone-end'
                        type='datetime-local'
                        className='app-modal-input'
                        required={true}
                        disabled={disabled}
                        value={formatDatetimeLocalValue(end)}
                        onChange={event => {
                            const parsed = parseDatetimeLocalValue(event.currentTarget.value)
                            if (parsed) {
                                onEndChange(parsed)
                            }
                        }}
                    />
                </div>
            </div>

            {burndownPreview && (
                <details className='app-modal-advanced'>
                    <summary>Burndown preview</summary>
                    <div className='app-modal-burndown-wrap'>{burndownPreview}</div>
                </details>
            )}

            {visibleError && (
                <div className='app-modal-error' role='alert'>
                    <ConflictIcon/>
                    <span>{visibleError}</span>
                </div>
            )}
        </div>
    )
}
