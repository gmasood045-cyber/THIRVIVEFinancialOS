import { createBrowserRouter } from 'react-router'
import Shell from '../shell/Shell.tsx'
import { HQRoute } from '../views/HQ.tsx'
import { LabRoute } from '../views/Lab.tsx'
import MissionsPage from '../views/Missions.tsx'
import OpsPage from '../views/Ops.tsx'
import { ChangesPanel, DataHealthPanel, EvidencePanel, EventsPanel, HorizonPanel, NotFound, WhyPanel, WorldHome, WorldSelection } from '../views/World.tsx'
import WorkspacePage from '../views/WorkspacePage.tsx'

export const router = createBrowserRouter([
  {
    path: '/',
    Component: Shell,
    children: [
      { index: true, Component: WorldHome },
      { path: 'world/:kind/:id?', Component: WorldSelection },
      { path: 'cash/:horizon', Component: HorizonPanel },
      { path: 'why', Component: WhyPanel },
      { path: 'evidence', Component: EvidencePanel },
      { path: 'data-health', Component: DataHealthPanel },
      { path: 'events', Component: EventsPanel },
      { path: 'changes', Component: ChangesPanel },
      { path: 'lab', Component: LabRoute },
      { path: 'lab/:panel', Component: LabRoute },
      { path: 'hq', Component: HQRoute },
      { path: 'hq/:panel/:id?', Component: HQRoute },
      { path: 'missions', Component: MissionsPage },
      { path: 'missions/:id', Component: MissionsPage },
      { path: 'ops', Component: OpsPage },
      { path: 'ops/:panel', Component: OpsPage },
      { path: 'workspace', Component: WorkspacePage },
      { path: 'workspace/:panel', Component: WorkspacePage },
      { path: '*', Component: NotFound },
    ],
  },
])
