import {
  buildEventPreparation,
  serviceFailure,
  serviceSuccess,
  type EventPreparationService,
  type Uuid,
} from '@project-car-garage/domain';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseEventService } from './events.ts';
import { SupabaseTaskService } from './tasks.ts';
import { SupabaseIssueService } from './issues.ts';
import { SupabaseMaintenanceService } from './maintenanceRules.ts';
import { SupabasePartService } from './parts.ts';

export class SupabaseEventPreparationService implements EventPreparationService {
  private readonly client: SupabaseClient;
  constructor(client: SupabaseClient) {
    this.client = client;
  }

  async getPreparation(eventId: Uuid) {
    try {
      const event = await new SupabaseEventService(this.client).getEvent(
        eventId,
      );
      if (!event.ok) return event;
      const vehicleId = event.data.event.vehicleId;
      const [tasks, maintenance, issues, parts] = await Promise.all([
        new SupabaseTaskService(this.client).listTasks(vehicleId, true),
        new SupabaseMaintenanceService(this.client).getMaintenanceStatus(
          vehicleId,
        ),
        new SupabaseIssueService(this.client).listIssues(vehicleId),
        new SupabasePartService(this.client).listVehicleParts({ vehicleId }),
      ]);
      if (!tasks.ok) return tasks;
      if (!maintenance.ok) return maintenance;
      if (!issues.ok) return issues;
      if (!parts.ok) return parts;
      return serviceSuccess(
        buildEventPreparation(
          event.data,
          tasks.data,
          maintenance.data,
          issues.data,
          parts.data,
        ),
      );
    } catch {
      return serviceFailure(
        'UNAVAILABLE',
        'Preparation could not be loaded. Check your connection and retry.',
      );
    }
  }
}
