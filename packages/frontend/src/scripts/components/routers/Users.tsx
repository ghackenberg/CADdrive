import * as React from 'react'
import { Route, Switch } from 'react-router'

import { useDisplayLocation } from '../../contexts/DisplayLocation'
import { UserView } from '../views/User'

const UserRouter = React.lazy(() => import('./User'))

const UsersRouter = () => {
    const displayLocation = useDisplayLocation()

    return (
        <Switch location={displayLocation}>
            <Route path="/users/:userId" component={UserRouter}/>
            <Route path="/users" component={UserView}/>
        </Switch>
    )
}

export default UsersRouter