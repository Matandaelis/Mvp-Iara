import {Routes} from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    redirectTo: 'portfolio',
  },
  {
    path: 'portfolio',
    loadComponent: () =>
      import('./features/portfolio/portfolio').then((m) => m.PortfolioComponent),
  },
  {
    path: 'results',
    loadComponent: () =>
      import('./features/results/results').then((m) => m.ResultsComponent),
  },
  {
    path: 'theory-of-change',
    loadComponent: () =>
      import('./features/theory-of-change/theory-of-change').then((m) => m.TheoryOfChangeComponent),
  },
  {
    path: 'data-ops',
    loadComponent: () =>
      import('./features/data-ops/data-ops').then((m) => m.DataOpsComponent),
  },
  {
    path: 'iati-mapper',
    loadComponent: () =>
      import('./features/iati-mapper/iati-mapper').then((m) => m.IatiSchemaMapperComponent),
  },
  {
    path: 'finance',
    loadComponent: () =>
      import('./features/finance/finance').then((m) => m.FinanceComponent),
  },
  {
    path: 'activity-based-costing',
    loadComponent: () =>
      import('./features/finance/activity-based-costing').then((m) => m.AbcCostingComponent),
  },
  {
    path: 'evaluations',
    loadComponent: () =>
      import('./features/evaluations/evaluations').then((m) => m.EvaluationsComponent),
  },
  {
    path: 'governance',
    loadComponent: () =>
      import('./features/governance/governance').then((m) => m.GovernanceComponent),
  },
  {path: 'dashboards', redirectTo: 'portfolio'},
  {path: 'logframes', redirectTo: 'results'},
  {path: 'data-tables', redirectTo: 'data-ops'},
  {path: 'reports', redirectTo: 'governance'},
  {path: 'spec', redirectTo: 'governance'},
  {
    path: '**',
    redirectTo: 'portfolio',
  },
];
