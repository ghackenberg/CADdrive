import * as React from 'react'
import { Redirect } from 'react-router'

import { UserClient } from 'productboard-client'

import { AuthContext } from '../../contexts/Auth'
import { useModalRoute } from '../../hooks/useModalRoute'
import { useCloseAuthModal } from '../dialogs/AuthModal'
import { LegalFooter } from '../snippets/LegalFooter'

import AuthIcon from '/src/images/auth.png'

export const AuthConsentView = () => {

    const { modalLink, openModal } = useModalRoute()
    const closeAuthModal = useCloseAuthModal()

    // CONTEXTS

    const { authContextUser, setAuthContextUser } = React.useContext(AuthContext)

    // STATES

    const [load, setLoad] = React.useState<boolean>(false)
    const [error, setError] = React.useState<string>()

    // FUNCTIONS

    async function handleAgree(event: React.UIEvent) {
        event.preventDefault()
        if (load) {
            return
        }
        // TODO handle unmount!
        try {
            setLoad(true)
            setError(undefined)
            const user = await UserClient.updateUser(authContextUser.userId, { consent: true, name: authContextUser.name, emailNotification: true })
            setAuthContextUser(user)
            setLoad(false)
            openModal('/auth/name')
        } catch (e) {
            setError('Action failed.')
            setLoad(false)
        }
    }
    
    function handleCancel(event: React.UIEvent) {
        event.preventDefault()
        if (load) {
            return
        }
        closeAuthModal()
    }

    return (
        authContextUser ? (
            <main className='view auth consent'>
                <div>
                    <div className='main center'>
                        <div>
                            <img src={AuthIcon} className='app-mono-icon'/>
                            <h5>Authentication process</h5>
                            <h1>Step 3: <span>User agreement</span></h1>
                            <p>
                                Please read carefully our <a href='https://caddrive.org/en/terms/' target='_blank'>terms of use</a> and <a href='https://caddrive.org/en/privacy/' target='_blank'>privacy policy</a>.
                                Then <strong>agree</strong> or <strong>cancel</strong> the authentication process.
                            </p>
                            <div>
                                <button type='button' className='button fill lightgray' disabled={load} onClick={handleCancel}>
                                    Cancel
                                </button>
                                <button type='button' className='button fill red' disabled={load} onClick={handleAgree}>
                                    {load ? 'Loading ...' : 'Agree'}
                                </button>
                            </div>
                            {error && <p className='auth-error' role='alert'>{error}</p>}
                        </div>
                    </div>
                    <LegalFooter/>
                </div>
            </main>
        ) : (
            <Redirect to={modalLink('/auth/email')}/>
        )
    )
}