import * as React from 'react'
import { Redirect } from 'react-router'

import { UserClient } from 'productboard-client'

import { AuthContext } from '../../contexts/Auth'
import { useModalRoute } from '../../hooks/useModalRoute'
import { LegalFooter } from '../snippets/LegalFooter'

import AuthIcon from '/src/images/auth.png'

export const AuthNameView = () => {

    const { modalLink, openModal } = useModalRoute()

    // REFS

    const inputRef = React.useRef<HTMLInputElement>()

    // CONTEXTS

    const { authContextUser, setAuthContextUser } = React.useContext(AuthContext)

    // STATES

    const [name, setName] = React.useState<string>(authContextUser ? authContextUser.name || '' : '')
    const [load, setLoad] = React.useState<boolean>(false)
    const [error, setError] = React.useState<string>()

    // EFFECTS

    React.useEffect(() => {
        if (authContextUser) {
            inputRef.current?.focus()
        }
    }, [authContextUser])

    // FUNCTIONS

    async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (load) {
            return
        }
        // TODO handle unmount!
        try {
            setLoad(true)
            setError(undefined)
            const user = await UserClient.updateUser(authContextUser.userId, { consent: authContextUser.consent, name, emailNotification: true })
            setAuthContextUser(user)
            setLoad(false)
            openModal('/auth/picture')
        } catch (e) {
            setError('Action failed.')
            setLoad(false)
        }
    }

    return (
        authContextUser ? (
            <main className='view auth name'>
                <div>
                    <div className='main center'>
                        <div>
                            <img src={AuthIcon} className='app-mono-icon'/>
                            <h5>Authentication process</h5>
                            <h1>Step 4: <span>Profile name</span></h1>
                            <p>
                                How do you want to be called on our platform?
                                Note that your profile name will be visible to other users.
                            </p>
                            <form onSubmit={handleSubmit}>
                                <input ref={inputRef} className='button fill lightgray' type='text' placeholder='Your profile name' disabled={load} value={name} onChange={event => setName(event.currentTarget.value)}/>
                                <button type='submit' className='button fill red' disabled={load}>
                                    {load ? 'Loading ...' : 'Next'}
                                </button>
                            </form>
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