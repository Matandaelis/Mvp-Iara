import {ChangeDetectionStrategy, Component, OnInit, inject, signal} from '@angular/core';
import {RouterLink, RouterLinkActive, RouterOutlet} from '@angular/router';
import {MatIconModule} from '@angular/material/icon';
import {RegionKey, UserRole, WorkspaceState} from './core/workspace-state';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, MatIconModule],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App implements OnInit {
  readonly state = inject(WorkspaceState);
  readonly mobileMenuOpen = signal<boolean>(false);

  readonly topNavItems = [
    {path: '/portfolio', label: 'Portfolio'},
    {path: '/results', label: 'Results'},
    {path: '/data-ops', label: 'Data Ops'},
    {path: '/finance', label: 'Finance'},
    {path: '/evaluations', label: 'Evaluations'},
    {path: '/governance', label: 'Governance'},
  ];

  readonly sidebarGroups = [
    {
      heading: 'Core Monitoring',
      items: [
        {
          path: '/portfolio',
          label: 'Portfolio & Command',
          icon: 'insights',
          desc: 'Dashboard · Charter · Risks',
        },
        {
          path: '/results',
          label: 'Results & Logframes',
          icon: 'account_tree',
          desc: 'ToC · Chain · Matrix',
        },
        {
          path: '/data-ops',
          label: 'Data Ops & DQA',
          icon: 'fact_check',
          desc: 'Rounds · ETL · DQA Gate',
        },
      ],
    },
    {
      heading: 'Evaluation & Finance',
      items: [
        {
          path: '/finance',
          label: 'Finance & 5Es VfM',
          icon: 'account_balance',
          desc: 'Budgets · Ledger · ABC · 5Es',
        },
        {
          path: '/evaluations',
          label: 'Impact Evaluations',
          icon: 'science',
          desc: 'IRB · DAC · Learning',
        },
      ],
    },
    {
      heading: 'Governance & Architecture',
      items: [
        {
          path: '/governance',
          label: 'Accountability & Spec',
          icon: 'verified_user',
          desc: 'AAP · Reports · .NET 11 Spec',
        },
      ],
    },
  ];

  ngOnInit(): void {
    void this.state.loadContext();
  }

  onRoleChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.state.setRole(select.value as UserRole);
  }

  onRegionChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.state.setRegion(select.value as RegionKey);
  }

  onCurrencyChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.state.setCurrency(select.value);
  }
}
