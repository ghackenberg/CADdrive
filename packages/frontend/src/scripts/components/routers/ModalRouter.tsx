import * as React from 'react'
import { Route, Switch } from 'react-router'

import { AuthModal } from '../dialogs/AuthModal'
import { IssueEditModal } from '../dialogs/IssueEditModal'
import { MemberSettingsModal } from '../dialogs/MemberSettingsModal'
import { MilestoneEditModal } from '../dialogs/MilestoneEditModal'
import { ProductSettingsModal } from '../dialogs/ProductSettingsModal'
import { UserSettingsModal } from '../dialogs/UserSettingsModal'
import { VersionUploadModal } from '../dialogs/VersionUploadModal'

export const ModalRouter: React.FC = () => (
    <Switch>
        <Route path='/products/new/settings' exact component={ProductSettingsModal}/>
        <Route path='/products/:productId/settings' exact component={ProductSettingsModal}/>
        <Route path='/products/:productId/members/:memberId/settings' exact component={MemberSettingsModal}/>
        <Route path='/products/:productId/milestones/:milestoneId/issues/:issueId/settings' exact component={IssueEditModal}/>
        <Route path='/products/:productId/milestones/:milestoneId/settings' exact component={MilestoneEditModal}/>
        <Route path='/products/:productId/issues/:issueId/settings' exact component={IssueEditModal}/>
        <Route path='/products/:productId/versions/:versionId/settings' exact component={VersionUploadModal}/>
        <Route path='/users/:userId/settings' exact component={UserSettingsModal}/>
        <Route path='/auth' component={AuthModal}/>
    </Switch>
)

export default ModalRouter