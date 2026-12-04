import * as React from 'react'
import { Redirect, Route, Switch } from 'react-router'

import { useDisplayLocation } from '../../contexts/DisplayLocation'
import {
    buildModalLinkState,
    getModalBackgroundPath,
    parseRouteTarget
} from '../../functions/routes'

const RedirectToModal: React.FC<{ to: string }> = ({ to }) => {
    const target = parseRouteTarget(to)
    return (
        <Redirect
            to={{
                pathname: target.pathname,
                search: target.search,
                hash: target.hash,
                state: buildModalLinkState({ pathname: getModalBackgroundPath(target.pathname) })
            }}
            push={false}
        />
    )
}

const UserRouter = () => {
    const displayLocation = useDisplayLocation()

    return (
        <Switch location={displayLocation}>
            <Route
                path="/users/:userId"
                render={({ match }) => (
                    <RedirectToModal to={`/users/${match.params['userId']}/settings`}/>
                )}
            />
        </Switch>
    )
}

export default UserRouter