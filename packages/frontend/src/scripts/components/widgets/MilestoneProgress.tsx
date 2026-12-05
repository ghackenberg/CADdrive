import * as React from 'react'

import { MilestoneRead } from 'productboard-common'

import { computeMilestoneProgress } from '../../functions/tableEngine'

export const MilestoneProgressWidget = (props: { milestone: MilestoneRead }) => {
    const progress = computeMilestoneProgress(props.milestone)

    return (
        <div className='progress'>
            <div style={{ width: `${progress}%` }}/>
        </div>
    )
}
