import * as React from 'react'

import { isPlausibleOptedOut, setPlausibleOptOut, subscribePlausibleOptOut } from '../../plausible'
import { ToggleSwitch } from '../controls/ToggleSwitch'
import { Modal } from '../modal/Modal'

export function usePlausibleOptOut(): [boolean, (optedOut: boolean) => void] {
    const [optedOut, setOptedOut] = React.useState<boolean>(() => isPlausibleOptedOut())

    React.useEffect(() => {
        setOptedOut(isPlausibleOptedOut())
        return subscribePlausibleOptOut(setOptedOut)
    }, [])

    const updateOptOut = React.useCallback((nextOptedOut: boolean) => {
        setPlausibleOptOut(nextOptedOut)
    }, [])

    return [optedOut, updateOptOut]
}

export interface PrivacySettingsModalProps {
    open: boolean
    onClose: () => void
    portal?: boolean
}

export const PrivacySettingsModal: React.FC<PrivacySettingsModalProps> = ({
    open,
    onClose,
    portal = true
}) => {
    const [optedOut, updateOptOut] = usePlausibleOptOut()

    return (
        <Modal
            open={open}
            onClose={onClose}
            variant='dialog'
            size='sm'
            portal={portal}
            title='Privacy & Analytics'
            subtitle='caddrive.com'
            closeLabel='Close privacy settings'
            footer={
                <div className='app-modal-btn-row'>
                    <button type='button' className='app-modal-btn app-modal-btn-primary' onClick={onClose}>
                        Done
                    </button>
                </div>
            }
        >
            <div className='app-modal-fields'>
                <p className='app-modal-hint'>
                    CADdrive uses cookieless Plausible Analytics (<code>analytics.mentawise.com</code>) to measure
                    aggregate usage without tracking individuals across sites.
                </p>

                <div className='app-modal-field'>
                    <ToggleSwitch
                        checked={!optedOut}
                        onChange={enabled => updateOptOut(!enabled)}
                        label='Web analytics (Plausible)'
                        description={
                            optedOut
                                ? 'Opted out — no pageviews are recorded in this browser.'
                                : 'Active — cookieless aggregate pageviews are recorded.'
                        }
                        tone='primary'
                        surface='pill'
                        ariaLabel='Web analytics (Plausible)'
                    />
                </div>

                <p className='app-modal-hint'>
                    Your choice is stored locally in <code>localStorage.plausible_ignore</code>. Read our full{' '}
                    <a href='https://caddrive.org/en/privacy/' target='_blank' rel='noopener noreferrer'>
                        Privacy Policy
                    </a>.
                </p>
            </div>
        </Modal>
    )
}
