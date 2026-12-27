export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      audit_log: {
        Row: {
          action: string;
          actor_id: string | null;
          channel: string;
          created_at: string;
          details: NonNullable<Json>;
          entity: string;
          entity_id: string | null;
          id: string;
          org_id: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity: string;
          entity_id?: string | null;
          id?: string;
          org_id: string;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity?: string;
          entity_id?: string | null;
          id?: string;
          org_id?: string;
        };
        Relationships: [];
      };
      audit_log_2026_12: {
        Row: {
          action: string;
          actor_id: string | null;
          channel: string;
          created_at: string;
          details: NonNullable<Json>;
          entity: string;
          entity_id: string | null;
          id: string;
          org_id: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity: string;
          entity_id?: string | null;
          id?: string;
          org_id: string;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity?: string;
          entity_id?: string | null;
          id?: string;
          org_id?: string;
        };
        Relationships: [];
      };
      audit_log_2027_01: {
        Row: {
          action: string;
          actor_id: string | null;
          channel: string;
          created_at: string;
          details: NonNullable<Json>;
          entity: string;
          entity_id: string | null;
          id: string;
          org_id: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity: string;
          entity_id?: string | null;
          id?: string;
          org_id: string;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity?: string;
          entity_id?: string | null;
          id?: string;
          org_id?: string;
        };
        Relationships: [];
      };
      audit_log_2027_02: {
        Row: {
          action: string;
          actor_id: string | null;
          channel: string;
          created_at: string;
          details: NonNullable<Json>;
          entity: string;
          entity_id: string | null;
          id: string;
          org_id: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity: string;
          entity_id?: string | null;
          id?: string;
          org_id: string;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity?: string;
          entity_id?: string | null;
          id?: string;
          org_id?: string;
        };
        Relationships: [];
      };
      audit_log_2027_03: {
        Row: {
          action: string;
          actor_id: string | null;
          channel: string;
          created_at: string;
          details: NonNullable<Json>;
          entity: string;
          entity_id: string | null;
          id: string;
          org_id: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity: string;
          entity_id?: string | null;
          id?: string;
          org_id: string;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity?: string;
          entity_id?: string | null;
          id?: string;
          org_id?: string;
        };
        Relationships: [];
      };
      audit_log_2027_04: {
        Row: {
          action: string;
          actor_id: string | null;
          channel: string;
          created_at: string;
          details: NonNullable<Json>;
          entity: string;
          entity_id: string | null;
          id: string;
          org_id: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity: string;
          entity_id?: string | null;
          id?: string;
          org_id: string;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity?: string;
          entity_id?: string | null;
          id?: string;
          org_id?: string;
        };
        Relationships: [];
      };
      audit_log_2027_05: {
        Row: {
          action: string;
          actor_id: string | null;
          channel: string;
          created_at: string;
          details: NonNullable<Json>;
          entity: string;
          entity_id: string | null;
          id: string;
          org_id: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity: string;
          entity_id?: string | null;
          id?: string;
          org_id: string;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity?: string;
          entity_id?: string | null;
          id?: string;
          org_id?: string;
        };
        Relationships: [];
      };
      audit_log_2027_06: {
        Row: {
          action: string;
          actor_id: string | null;
          channel: string;
          created_at: string;
          details: NonNullable<Json>;
          entity: string;
          entity_id: string | null;
          id: string;
          org_id: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity: string;
          entity_id?: string | null;
          id?: string;
          org_id: string;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity?: string;
          entity_id?: string | null;
          id?: string;
          org_id?: string;
        };
        Relationships: [];
      };
      audit_log_2027_07: {
        Row: {
          action: string;
          actor_id: string | null;
          channel: string;
          created_at: string;
          details: NonNullable<Json>;
          entity: string;
          entity_id: string | null;
          id: string;
          org_id: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity: string;
          entity_id?: string | null;
          id?: string;
          org_id: string;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity?: string;
          entity_id?: string | null;
          id?: string;
          org_id?: string;
        };
        Relationships: [];
      };
      audit_log_2027_08: {
        Row: {
          action: string;
          actor_id: string | null;
          channel: string;
          created_at: string;
          details: NonNullable<Json>;
          entity: string;
          entity_id: string | null;
          id: string;
          org_id: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity: string;
          entity_id?: string | null;
          id?: string;
          org_id: string;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity?: string;
          entity_id?: string | null;
          id?: string;
          org_id?: string;
        };
        Relationships: [];
      };
      audit_log_2027_09: {
        Row: {
          action: string;
          actor_id: string | null;
          channel: string;
          created_at: string;
          details: NonNullable<Json>;
          entity: string;
          entity_id: string | null;
          id: string;
          org_id: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity: string;
          entity_id?: string | null;
          id?: string;
          org_id: string;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity?: string;
          entity_id?: string | null;
          id?: string;
          org_id?: string;
        };
        Relationships: [];
      };
      audit_log_2027_10: {
        Row: {
          action: string;
          actor_id: string | null;
          channel: string;
          created_at: string;
          details: NonNullable<Json>;
          entity: string;
          entity_id: string | null;
          id: string;
          org_id: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity: string;
          entity_id?: string | null;
          id?: string;
          org_id: string;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity?: string;
          entity_id?: string | null;
          id?: string;
          org_id?: string;
        };
        Relationships: [];
      };
      audit_log_2027_11: {
        Row: {
          action: string;
          actor_id: string | null;
          channel: string;
          created_at: string;
          details: NonNullable<Json>;
          entity: string;
          entity_id: string | null;
          id: string;
          org_id: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity: string;
          entity_id?: string | null;
          id?: string;
          org_id: string;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity?: string;
          entity_id?: string | null;
          id?: string;
          org_id?: string;
        };
        Relationships: [];
      };
      audit_log_2027_12: {
        Row: {
          action: string;
          actor_id: string | null;
          channel: string;
          created_at: string;
          details: NonNullable<Json>;
          entity: string;
          entity_id: string | null;
          id: string;
          org_id: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity: string;
          entity_id?: string | null;
          id?: string;
          org_id: string;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity?: string;
          entity_id?: string | null;
          id?: string;
          org_id?: string;
        };
        Relationships: [];
      };
      audit_log_default: {
        Row: {
          action: string;
          actor_id: string | null;
          channel: string;
          created_at: string;
          details: NonNullable<Json>;
          entity: string;
          entity_id: string | null;
          id: string;
          org_id: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity: string;
          entity_id?: string | null;
          id?: string;
          org_id: string;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          channel?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          entity?: string;
          entity_id?: string | null;
          id?: string;
          org_id?: string;
        };
        Relationships: [];
      };
      bed_alerts: {
        Row: {
          bed_id: string;
          enquiry_id: string;
          id: string;
          opens_on: string;
          org_id: string;
          property_id: string;
          sent_at: string;
          sent_by: string;
        };
        ComputedFields: never;
        Insert: {
          bed_id: string;
          enquiry_id: string;
          id?: string;
          opens_on: string;
          org_id: string;
          property_id: string;
          sent_at?: string;
          sent_by: string;
        };
        Update: {
          bed_id?: string;
          enquiry_id?: string;
          id?: string;
          opens_on?: string;
          org_id?: string;
          property_id?: string;
          sent_at?: string;
          sent_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'bed_alerts_bed_id_fkey';
            columns: ['bed_id'];
            isOneToOne: false;
            referencedRelation: 'bed_status';
            referencedColumns: ['bed_id'];
          },
          {
            foreignKeyName: 'bed_alerts_bed_id_fkey';
            columns: ['bed_id'];
            isOneToOne: false;
            referencedRelation: 'beds';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'bed_alerts_enquiry_id_fkey';
            columns: ['enquiry_id'];
            isOneToOne: false;
            referencedRelation: 'enquiries';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'bed_alerts_org_id_property_id_fkey';
            columns: ['org_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['org_id', 'id'];
          },
        ];
      };
      bed_assignments: {
        Row: {
          bed_id: string;
          created_at: string;
          from_date: string;
          id: string;
          org_id: string;
          period: unknown;
          property_id: string;
          status: Database['public']['Enums']['assignment_status'];
          tenancy_id: string;
          to_date: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          bed_id: string;
          created_at?: string;
          from_date: string;
          id?: string;
          org_id: string;
          period?: never;
          property_id: string;
          status?: Database['public']['Enums']['assignment_status'];
          tenancy_id: string;
          to_date?: string | null;
          updated_at?: string;
        };
        Update: {
          bed_id?: string;
          created_at?: string;
          from_date?: string;
          id?: string;
          org_id?: string;
          period?: never;
          property_id?: string;
          status?: Database['public']['Enums']['assignment_status'];
          tenancy_id?: string;
          to_date?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'bed_assignments_org_id_property_id_bed_id_fkey';
            columns: ['org_id', 'property_id', 'bed_id'];
            isOneToOne: false;
            referencedRelation: 'bed_status';
            referencedColumns: ['org_id', 'property_id', 'bed_id'];
          },
          {
            foreignKeyName: 'bed_assignments_org_id_property_id_bed_id_fkey';
            columns: ['org_id', 'property_id', 'bed_id'];
            isOneToOne: false;
            referencedRelation: 'beds';
            referencedColumns: ['org_id', 'property_id', 'id'];
          },
          {
            foreignKeyName: 'bed_assignments_org_id_property_id_tenancy_id_fkey';
            columns: ['org_id', 'property_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancies';
            referencedColumns: ['org_id', 'property_id', 'id'];
          },
          {
            foreignKeyName: 'bed_assignments_org_id_property_id_tenancy_id_fkey';
            columns: ['org_id', 'property_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancy_balances';
            referencedColumns: ['org_id', 'property_id', 'tenancy_id'];
          },
        ];
      };
      beds: {
        Row: {
          blocked: boolean;
          blocked_reason: string | null;
          created_at: string;
          id: string;
          label: string;
          org_id: string;
          property_id: string;
          room_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          blocked?: boolean;
          blocked_reason?: string | null;
          created_at?: string;
          id?: string;
          label: string;
          org_id: string;
          property_id: string;
          room_id: string;
          updated_at?: string;
        };
        Update: {
          blocked?: boolean;
          blocked_reason?: string | null;
          created_at?: string;
          id?: string;
          label?: string;
          org_id?: string;
          property_id?: string;
          room_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'beds_org_id_property_id_room_id_fkey';
            columns: ['org_id', 'property_id', 'room_id'];
            isOneToOne: false;
            referencedRelation: 'rooms';
            referencedColumns: ['org_id', 'property_id', 'id'];
          },
        ];
      };
      bill_events: {
        Row: {
          amount: number | null;
          by_user: string | null;
          created_at: string;
          details: NonNullable<Json>;
          id: string;
          invoice_id: string | null;
          kind: string;
          note: string | null;
          org_id: string;
          property_id: string;
          request_id: string | null;
          role: string;
          tenancy_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount?: number | null;
          by_user?: string | null;
          created_at?: string;
          details?: NonNullable<Json>;
          id?: string;
          invoice_id?: string | null;
          kind: string;
          note?: string | null;
          org_id: string;
          property_id: string;
          request_id?: string | null;
          role: string;
          tenancy_id: string;
        };
        Update: {
          amount?: number | null;
          by_user?: string | null;
          created_at?: string;
          details?: NonNullable<Json>;
          id?: string;
          invoice_id?: string | null;
          kind?: string;
          note?: string | null;
          org_id?: string;
          property_id?: string;
          request_id?: string | null;
          role?: string;
          tenancy_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'bill_events_org_id_invoice_id_fkey';
            columns: ['org_id', 'invoice_id'];
            isOneToOne: false;
            referencedRelation: 'bill_status';
            referencedColumns: ['org_id', 'invoice_id'];
          },
          {
            foreignKeyName: 'bill_events_org_id_invoice_id_fkey';
            columns: ['org_id', 'invoice_id'];
            isOneToOne: false;
            referencedRelation: 'invoice_balances';
            referencedColumns: ['org_id', 'id'];
          },
          {
            foreignKeyName: 'bill_events_org_id_invoice_id_fkey';
            columns: ['org_id', 'invoice_id'];
            isOneToOne: false;
            referencedRelation: 'invoices';
            referencedColumns: ['org_id', 'id'];
          },
          {
            foreignKeyName: 'bill_events_org_id_property_id_tenancy_id_fkey';
            columns: ['org_id', 'property_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancies';
            referencedColumns: ['org_id', 'property_id', 'id'];
          },
          {
            foreignKeyName: 'bill_events_org_id_property_id_tenancy_id_fkey';
            columns: ['org_id', 'property_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancy_balances';
            referencedColumns: ['org_id', 'property_id', 'tenancy_id'];
          },
          {
            foreignKeyName: 'bill_events_org_id_request_id_fkey';
            columns: ['org_id', 'request_id'];
            isOneToOne: false;
            referencedRelation: 'rent_requests';
            referencedColumns: ['org_id', 'id'];
          },
        ];
      };
      cash_handovers: {
        Row: {
          created_at: string;
          handed_by: string;
          handed_on: string;
          id: string;
          note: string | null;
          org_id: string;
          property_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          handed_by: string;
          handed_on: string;
          id?: string;
          note?: string | null;
          org_id: string;
          property_id: string;
        };
        Update: {
          created_at?: string;
          handed_by?: string;
          handed_on?: string;
          id?: string;
          note?: string | null;
          org_id?: string;
          property_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'cash_handovers_org_id_property_id_fkey';
            columns: ['org_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['org_id', 'id'];
          },
        ];
      };
      complaint_updates: {
        Row: {
          actor_id: string | null;
          actor_role: string;
          channel: string;
          complaint_id: string;
          created_at: string;
          id: string;
          note: string | null;
          org_id: string;
          status: Database['public']['Enums']['complaint_status'];
        };
        ComputedFields: never;
        Insert: {
          actor_id?: string | null;
          actor_role: string;
          channel?: string;
          complaint_id: string;
          created_at?: string;
          id?: string;
          note?: string | null;
          org_id: string;
          status: Database['public']['Enums']['complaint_status'];
        };
        Update: {
          actor_id?: string | null;
          actor_role?: string;
          channel?: string;
          complaint_id?: string;
          created_at?: string;
          id?: string;
          note?: string | null;
          org_id?: string;
          status?: Database['public']['Enums']['complaint_status'];
        };
        Relationships: [
          {
            foreignKeyName: 'complaint_updates_org_id_complaint_id_fkey';
            columns: ['org_id', 'complaint_id'];
            isOneToOne: false;
            referencedRelation: 'complaints';
            referencedColumns: ['org_id', 'id'];
          },
        ];
      };
      complaints: {
        Row: {
          category: Database['public']['Enums']['complaint_category'];
          created_at: string;
          fixed_at: string | null;
          id: string;
          note: string;
          opened_at: string;
          opened_by: string;
          org_id: string;
          property_id: string;
          raised_by_role: string;
          reopened: number;
          status: Database['public']['Enums']['complaint_status'];
          tenancy_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          category: Database['public']['Enums']['complaint_category'];
          created_at?: string;
          fixed_at?: string | null;
          id?: string;
          note: string;
          opened_at: string;
          opened_by: string;
          org_id: string;
          property_id: string;
          raised_by_role: string;
          reopened?: number;
          status?: Database['public']['Enums']['complaint_status'];
          tenancy_id: string;
          updated_at?: string;
        };
        Update: {
          category?: Database['public']['Enums']['complaint_category'];
          created_at?: string;
          fixed_at?: string | null;
          id?: string;
          note?: string;
          opened_at?: string;
          opened_by?: string;
          org_id?: string;
          property_id?: string;
          raised_by_role?: string;
          reopened?: number;
          status?: Database['public']['Enums']['complaint_status'];
          tenancy_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'complaints_org_id_property_id_tenancy_id_fkey';
            columns: ['org_id', 'property_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancies';
            referencedColumns: ['org_id', 'property_id', 'id'];
          },
          {
            foreignKeyName: 'complaints_org_id_property_id_tenancy_id_fkey';
            columns: ['org_id', 'property_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancy_balances';
            referencedColumns: ['org_id', 'property_id', 'tenancy_id'];
          },
        ];
      };
      consents: {
        Row: {
          accepted_at: string;
          claim_id: string | null;
          id: string;
          notice_version: string;
          org_id: string;
          rules_text: string | null;
          tenancy_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          accepted_at?: string;
          claim_id?: string | null;
          id?: string;
          notice_version: string;
          org_id: string;
          rules_text?: string | null;
          tenancy_id?: string | null;
        };
        Update: {
          accepted_at?: string;
          claim_id?: string | null;
          id?: string;
          notice_version?: string;
          org_id?: string;
          rules_text?: string | null;
          tenancy_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'consents_claim_fk';
            columns: ['org_id', 'claim_id'];
            isOneToOne: false;
            referencedRelation: 'resident_claims';
            referencedColumns: ['org_id', 'id'];
          },
          {
            foreignKeyName: 'consents_org_id_tenancy_id_fkey';
            columns: ['org_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancies';
            referencedColumns: ['org_id', 'id'];
          },
          {
            foreignKeyName: 'consents_org_id_tenancy_id_fkey';
            columns: ['org_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancy_balances';
            referencedColumns: ['org_id', 'tenancy_id'];
          },
        ];
      };
      deposit_ledger: {
        Row: {
          amount: number;
          created_at: string;
          created_by: string;
          id: string;
          kind: Database['public']['Enums']['deposit_kind'];
          note: string | null;
          on_date: string;
          org_id: string;
          property_id: string;
          tenancy_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          created_at?: string;
          created_by: string;
          id?: string;
          kind: Database['public']['Enums']['deposit_kind'];
          note?: string | null;
          on_date: string;
          org_id: string;
          property_id: string;
          tenancy_id: string;
        };
        Update: {
          amount?: number;
          created_at?: string;
          created_by?: string;
          id?: string;
          kind?: Database['public']['Enums']['deposit_kind'];
          note?: string | null;
          on_date?: string;
          org_id?: string;
          property_id?: string;
          tenancy_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'deposit_ledger_org_id_property_id_tenancy_id_fkey';
            columns: ['org_id', 'property_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancies';
            referencedColumns: ['org_id', 'property_id', 'id'];
          },
          {
            foreignKeyName: 'deposit_ledger_org_id_property_id_tenancy_id_fkey';
            columns: ['org_id', 'property_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancy_balances';
            referencedColumns: ['org_id', 'property_id', 'tenancy_id'];
          },
        ];
      };
      enquiries: {
        Row: {
          beds_per_room: number | null;
          created_at: string;
          full_name: string;
          id: string;
          invite_id: string | null;
          move_in_month: string;
          opt_in_at: string | null;
          opt_in_wording: string | null;
          org_id: string;
          phone: string;
          property_id: string;
          status: Database['public']['Enums']['enquiry_status'];
          updated_at: string;
          visit_on: string | null;
          visit_time: Database['public']['Enums']['visit_time'];
          whatsapp_opt_in: boolean;
        };
        ComputedFields: never;
        Insert: {
          beds_per_room?: number | null;
          created_at?: string;
          full_name: string;
          id?: string;
          invite_id?: string | null;
          move_in_month: string;
          opt_in_at?: string | null;
          opt_in_wording?: string | null;
          org_id: string;
          phone: string;
          property_id: string;
          status?: Database['public']['Enums']['enquiry_status'];
          updated_at?: string;
          visit_on?: string | null;
          visit_time: Database['public']['Enums']['visit_time'];
          whatsapp_opt_in?: boolean;
        };
        Update: {
          beds_per_room?: number | null;
          created_at?: string;
          full_name?: string;
          id?: string;
          invite_id?: string | null;
          move_in_month?: string;
          opt_in_at?: string | null;
          opt_in_wording?: string | null;
          org_id?: string;
          phone?: string;
          property_id?: string;
          status?: Database['public']['Enums']['enquiry_status'];
          updated_at?: string;
          visit_on?: string | null;
          visit_time?: Database['public']['Enums']['visit_time'];
          whatsapp_opt_in?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: 'enquiries_invite_id_fkey';
            columns: ['invite_id'];
            isOneToOne: false;
            referencedRelation: 'invites';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'enquiries_org_id_property_id_fkey';
            columns: ['org_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['org_id', 'id'];
          },
        ];
      };
      floors: {
        Row: {
          created_at: string;
          id: string;
          name: string;
          org_id: string;
          property_id: string;
          sort: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          name: string;
          org_id: string;
          property_id: string;
          sort?: number;
        };
        Update: {
          created_at?: string;
          id?: string;
          name?: string;
          org_id?: string;
          property_id?: string;
          sort?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'floors_org_id_property_id_fkey';
            columns: ['org_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['org_id', 'id'];
          },
        ];
      };
      founder_log: {
        Row: {
          action: string;
          created_at: string;
          details: NonNullable<Json>;
          founder_id: string;
          id: string;
          message_id: string | null;
          property_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          created_at?: string;
          details?: NonNullable<Json>;
          founder_id: string;
          id?: string;
          message_id?: string | null;
          property_id?: string | null;
        };
        Update: {
          action?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          founder_id?: string;
          id?: string;
          message_id?: string | null;
          property_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'founder_log_property_id_fkey';
            columns: ['property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['id'];
          },
        ];
      };
      founders: {
        Row: {
          added_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          added_at?: string;
          user_id: string;
        };
        Update: {
          added_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      id_documents: {
        Row: {
          claim_id: string | null;
          content_type: string | null;
          created_at: string;
          deleted_at: string | null;
          deleting_at: string | null;
          doc_type: Database['public']['Enums']['id_doc_type'];
          id: string;
          org_id: string;
          reject_reason: string | null;
          size_bytes: number | null;
          status: Database['public']['Enums']['id_doc_status'];
          storage_path: string;
          tenancy_id: string | null;
          uploaded_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          claim_id?: string | null;
          content_type?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          deleting_at?: string | null;
          doc_type: Database['public']['Enums']['id_doc_type'];
          id?: string;
          org_id: string;
          reject_reason?: string | null;
          size_bytes?: number | null;
          status?: Database['public']['Enums']['id_doc_status'];
          storage_path: string;
          tenancy_id?: string | null;
          uploaded_at?: string | null;
        };
        Update: {
          claim_id?: string | null;
          content_type?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          deleting_at?: string | null;
          doc_type?: Database['public']['Enums']['id_doc_type'];
          id?: string;
          org_id?: string;
          reject_reason?: string | null;
          size_bytes?: number | null;
          status?: Database['public']['Enums']['id_doc_status'];
          storage_path?: string;
          tenancy_id?: string | null;
          uploaded_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'id_documents_claim_fk';
            columns: ['org_id', 'claim_id'];
            isOneToOne: false;
            referencedRelation: 'resident_claims';
            referencedColumns: ['org_id', 'id'];
          },
          {
            foreignKeyName: 'id_documents_org_id_tenancy_id_fkey';
            columns: ['org_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancies';
            referencedColumns: ['org_id', 'id'];
          },
          {
            foreignKeyName: 'id_documents_org_id_tenancy_id_fkey';
            columns: ['org_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancy_balances';
            referencedColumns: ['org_id', 'tenancy_id'];
          },
        ];
      };
      invites: {
        Row: {
          bed_id: string;
          created_at: string;
          created_by: string;
          created_role: string;
          deposit: number | null;
          expires_at: string;
          full_name: string | null;
          id: string;
          join_date: string;
          monthly_rent: number | null;
          needs_ok: boolean;
          org_id: string;
          phone: string | null;
          property_id: string;
          revoked_at: string | null;
          standard_rent: number | null;
          tenancy_id: string | null;
          token_hash: string;
          used_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          bed_id: string;
          created_at?: string;
          created_by: string;
          created_role: string;
          deposit?: number | null;
          expires_at: string;
          full_name?: string | null;
          id?: string;
          join_date: string;
          monthly_rent?: number | null;
          needs_ok?: boolean;
          org_id: string;
          phone?: string | null;
          property_id: string;
          revoked_at?: string | null;
          standard_rent?: number | null;
          tenancy_id?: string | null;
          token_hash: string;
          used_at?: string | null;
        };
        Update: {
          bed_id?: string;
          created_at?: string;
          created_by?: string;
          created_role?: string;
          deposit?: number | null;
          expires_at?: string;
          full_name?: string | null;
          id?: string;
          join_date?: string;
          monthly_rent?: number | null;
          needs_ok?: boolean;
          org_id?: string;
          phone?: string | null;
          property_id?: string;
          revoked_at?: string | null;
          standard_rent?: number | null;
          tenancy_id?: string | null;
          token_hash?: string;
          used_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'invites_org_id_property_id_fkey';
            columns: ['org_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['org_id', 'id'];
          },
          {
            foreignKeyName: 'invites_org_id_tenancy_id_fkey';
            columns: ['org_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancies';
            referencedColumns: ['org_id', 'id'];
          },
          {
            foreignKeyName: 'invites_org_id_tenancy_id_fkey';
            columns: ['org_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancy_balances';
            referencedColumns: ['org_id', 'tenancy_id'];
          },
        ];
      };
      invoice_lines: {
        Row: {
          amount: number;
          cancels_line_id: string | null;
          created_at: string;
          created_by: string;
          description: string;
          from_date: string | null;
          id: string;
          invoice_id: string;
          kind: Database['public']['Enums']['invoice_line_kind'];
          org_id: string;
          tenancy_id: string;
          to_date: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          cancels_line_id?: string | null;
          created_at?: string;
          created_by: string;
          description: string;
          from_date?: string | null;
          id?: string;
          invoice_id: string;
          kind: Database['public']['Enums']['invoice_line_kind'];
          org_id: string;
          tenancy_id: string;
          to_date?: string | null;
        };
        Update: {
          amount?: number;
          cancels_line_id?: string | null;
          created_at?: string;
          created_by?: string;
          description?: string;
          from_date?: string | null;
          id?: string;
          invoice_id?: string;
          kind?: Database['public']['Enums']['invoice_line_kind'];
          org_id?: string;
          tenancy_id?: string;
          to_date?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'invoice_lines_cancels_line_id_fkey';
            columns: ['cancels_line_id'];
            isOneToOne: true;
            referencedRelation: 'invoice_lines';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'invoice_lines_org_id_invoice_id_fkey';
            columns: ['org_id', 'invoice_id'];
            isOneToOne: false;
            referencedRelation: 'bill_status';
            referencedColumns: ['org_id', 'invoice_id'];
          },
          {
            foreignKeyName: 'invoice_lines_org_id_invoice_id_fkey';
            columns: ['org_id', 'invoice_id'];
            isOneToOne: false;
            referencedRelation: 'invoice_balances';
            referencedColumns: ['org_id', 'id'];
          },
          {
            foreignKeyName: 'invoice_lines_org_id_invoice_id_fkey';
            columns: ['org_id', 'invoice_id'];
            isOneToOne: false;
            referencedRelation: 'invoices';
            referencedColumns: ['org_id', 'id'];
          },
        ];
      };
      invoices: {
        Row: {
          created_at: string;
          created_by: string;
          due_date: string;
          id: string;
          kind: Database['public']['Enums']['invoice_kind'];
          org_id: string;
          period_from: string | null;
          period_to: string | null;
          property_id: string;
          tenancy_id: string;
          open_rent_request: string | null;
        };
        ComputedFields: 'open_rent_request';
        Insert: {
          created_at?: string;
          created_by: string;
          due_date: string;
          id?: string;
          kind: Database['public']['Enums']['invoice_kind'];
          org_id: string;
          period_from?: string | null;
          period_to?: string | null;
          property_id: string;
          tenancy_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          due_date?: string;
          id?: string;
          kind?: Database['public']['Enums']['invoice_kind'];
          org_id?: string;
          period_from?: string | null;
          period_to?: string | null;
          property_id?: string;
          tenancy_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'invoices_org_id_property_id_tenancy_id_fkey';
            columns: ['org_id', 'property_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancies';
            referencedColumns: ['org_id', 'property_id', 'id'];
          },
          {
            foreignKeyName: 'invoices_org_id_property_id_tenancy_id_fkey';
            columns: ['org_id', 'property_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancy_balances';
            referencedColumns: ['org_id', 'property_id', 'tenancy_id'];
          },
        ];
      };
      membership_properties: {
        Row: {
          created_at: string;
          membership_id: string;
          org_id: string;
          property_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          membership_id: string;
          org_id: string;
          property_id: string;
        };
        Update: {
          created_at?: string;
          membership_id?: string;
          org_id?: string;
          property_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'membership_properties_membership_id_fkey';
            columns: ['membership_id'];
            isOneToOne: false;
            referencedRelation: 'memberships';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'membership_properties_membership_id_fkey';
            columns: ['membership_id'];
            isOneToOne: false;
            referencedRelation: 'staff_list';
            referencedColumns: ['membership_id'];
          },
          {
            foreignKeyName: 'membership_properties_org_id_property_id_fkey';
            columns: ['org_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['org_id', 'id'];
          },
        ];
      };
      memberships: {
        Row: {
          added_by: string | null;
          created_at: string;
          id: string;
          org_id: string;
          role: Database['public']['Enums']['membership_role'];
          status: Database['public']['Enums']['membership_status'];
          updated_at: string;
          user_id: string;
          welcomed_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          added_by?: string | null;
          created_at?: string;
          id?: string;
          org_id: string;
          role: Database['public']['Enums']['membership_role'];
          status?: Database['public']['Enums']['membership_status'];
          updated_at?: string;
          user_id: string;
          welcomed_at?: string | null;
        };
        Update: {
          added_by?: string | null;
          created_at?: string;
          id?: string;
          org_id?: string;
          role?: Database['public']['Enums']['membership_role'];
          status?: Database['public']['Enums']['membership_status'];
          updated_at?: string;
          user_id?: string;
          welcomed_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'memberships_org_id_fkey';
            columns: ['org_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
        ];
      };
      org_secrets: {
        Row: {
          created_at: string;
          link_key: string;
          org_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          link_key?: string;
          org_id: string;
        };
        Update: {
          created_at?: string;
          link_key?: string;
          org_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'org_secrets_org_id_fkey';
            columns: ['org_id'];
            isOneToOne: true;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
        ];
      };
      organizations: {
        Row: {
          created_at: string;
          created_by: string;
          id: string;
          name: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by: string;
          id?: string;
          name: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          id?: string;
          name?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      payments: {
        Row: {
          amount: number;
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          handover_id: string | null;
          id: string;
          invoice_id: string | null;
          method: Database['public']['Enums']['payment_method'];
          note: string | null;
          org_id: string;
          paid_on: string;
          property_id: string;
          recorded_by: string | null;
          recorded_role: string;
          reject_reason: string | null;
          request_id: string | null;
          sent_at: string | null;
          status: Database['public']['Enums']['payment_status'];
          tenancy_id: string;
          upi_ref: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          handover_id?: string | null;
          id?: string;
          invoice_id?: string | null;
          method: Database['public']['Enums']['payment_method'];
          note?: string | null;
          org_id: string;
          paid_on: string;
          property_id: string;
          recorded_by?: string | null;
          recorded_role: string;
          reject_reason?: string | null;
          request_id?: string | null;
          sent_at?: string | null;
          status?: Database['public']['Enums']['payment_status'];
          tenancy_id: string;
          upi_ref?: string | null;
        };
        Update: {
          amount?: number;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          handover_id?: string | null;
          id?: string;
          invoice_id?: string | null;
          method?: Database['public']['Enums']['payment_method'];
          note?: string | null;
          org_id?: string;
          paid_on?: string;
          property_id?: string;
          recorded_by?: string | null;
          recorded_role?: string;
          reject_reason?: string | null;
          request_id?: string | null;
          sent_at?: string | null;
          status?: Database['public']['Enums']['payment_status'];
          tenancy_id?: string;
          upi_ref?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'payments_handover_id_fkey';
            columns: ['handover_id'];
            isOneToOne: false;
            referencedRelation: 'cash_handovers';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payments_org_id_invoice_id_fkey';
            columns: ['org_id', 'invoice_id'];
            isOneToOne: false;
            referencedRelation: 'bill_status';
            referencedColumns: ['org_id', 'invoice_id'];
          },
          {
            foreignKeyName: 'payments_org_id_invoice_id_fkey';
            columns: ['org_id', 'invoice_id'];
            isOneToOne: false;
            referencedRelation: 'invoice_balances';
            referencedColumns: ['org_id', 'id'];
          },
          {
            foreignKeyName: 'payments_org_id_invoice_id_fkey';
            columns: ['org_id', 'invoice_id'];
            isOneToOne: false;
            referencedRelation: 'invoices';
            referencedColumns: ['org_id', 'id'];
          },
          {
            foreignKeyName: 'payments_org_id_property_id_tenancy_id_fkey';
            columns: ['org_id', 'property_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancies';
            referencedColumns: ['org_id', 'property_id', 'id'];
          },
          {
            foreignKeyName: 'payments_org_id_property_id_tenancy_id_fkey';
            columns: ['org_id', 'property_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancy_balances';
            referencedColumns: ['org_id', 'property_id', 'tenancy_id'];
          },
          {
            foreignKeyName: 'payments_org_id_request_id_fkey';
            columns: ['org_id', 'request_id'];
            isOneToOne: false;
            referencedRelation: 'rent_requests';
            referencedColumns: ['org_id', 'id'];
          },
        ];
      };
      profiles: {
        Row: {
          created_at: string;
          email: string | null;
          full_name: string | null;
          id: string;
          phone: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          email?: string | null;
          full_name?: string | null;
          id: string;
          phone?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          email?: string | null;
          full_name?: string | null;
          id?: string;
          phone?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      properties: {
        Row: {
          address: string | null;
          area: string | null;
          city: string;
          created_at: string;
          enquiry_token: string | null;
          id: string;
          live_at: string | null;
          name: string;
          org_id: string;
          pg_type: Database['public']['Enums']['pg_type'] | null;
          self_managed: boolean;
          setup_step: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          address?: string | null;
          area?: string | null;
          city: string;
          created_at?: string;
          enquiry_token?: string | null;
          id?: string;
          live_at?: string | null;
          name: string;
          org_id: string;
          pg_type?: Database['public']['Enums']['pg_type'] | null;
          self_managed?: boolean;
          setup_step?: number;
          updated_at?: string;
        };
        Update: {
          address?: string | null;
          area?: string | null;
          city?: string;
          created_at?: string;
          enquiry_token?: string | null;
          id?: string;
          live_at?: string | null;
          name?: string;
          org_id?: string;
          pg_type?: Database['public']['Enums']['pg_type'] | null;
          self_managed?: boolean;
          setup_step?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'properties_org_id_fkey';
            columns: ['org_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
        ];
      };
      property_settings: {
        Row: {
          billing_mode: Database['public']['Enums']['billing_mode'] | null;
          created_at: string;
          deposit_months: number;
          due_day: number;
          house_rules: string | null;
          id_retention_days: number;
          late_fee_amount: number;
          late_fee_cap: number | null;
          late_fee_grace_days: number;
          late_fee_kind: Database['public']['Enums']['late_fee_kind'];
          lock_in_months: number;
          notice_days: number;
          org_id: string;
          payee_name: string | null;
          property_id: string;
          updated_at: string;
          upi_id: string | null;
          whatsapp_actions: boolean;
          whatsapp_assistant: boolean;
          whatsapp_messages: boolean;
        };
        ComputedFields: never;
        Insert: {
          billing_mode?: Database['public']['Enums']['billing_mode'] | null;
          created_at?: string;
          deposit_months?: number;
          due_day?: number;
          house_rules?: string | null;
          id_retention_days?: number;
          late_fee_amount?: number;
          late_fee_cap?: number | null;
          late_fee_grace_days?: number;
          late_fee_kind?: Database['public']['Enums']['late_fee_kind'];
          lock_in_months?: number;
          notice_days?: number;
          org_id: string;
          payee_name?: string | null;
          property_id: string;
          updated_at?: string;
          upi_id?: string | null;
          whatsapp_actions?: boolean;
          whatsapp_assistant?: boolean;
          whatsapp_messages?: boolean;
        };
        Update: {
          billing_mode?: Database['public']['Enums']['billing_mode'] | null;
          created_at?: string;
          deposit_months?: number;
          due_day?: number;
          house_rules?: string | null;
          id_retention_days?: number;
          late_fee_amount?: number;
          late_fee_cap?: number | null;
          late_fee_grace_days?: number;
          late_fee_kind?: Database['public']['Enums']['late_fee_kind'];
          lock_in_months?: number;
          notice_days?: number;
          org_id?: string;
          payee_name?: string | null;
          property_id?: string;
          updated_at?: string;
          upi_id?: string | null;
          whatsapp_actions?: boolean;
          whatsapp_assistant?: boolean;
          whatsapp_messages?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: 'property_settings_org_id_property_id_fkey';
            columns: ['org_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['org_id', 'id'];
          },
        ];
      };
      rate_decisions: {
        Row: {
          asked_by: string;
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          id: string;
          invite_id: string;
          offered_rent: number;
          org_id: string;
          property_id: string;
          standard_rent: number | null;
          status: Database['public']['Enums']['rate_status'];
          tenancy_id: string;
        };
        ComputedFields: never;
        Insert: {
          asked_by: string;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          id?: string;
          invite_id: string;
          offered_rent: number;
          org_id: string;
          property_id: string;
          standard_rent?: number | null;
          status?: Database['public']['Enums']['rate_status'];
          tenancy_id: string;
        };
        Update: {
          asked_by?: string;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          id?: string;
          invite_id?: string;
          offered_rent?: number;
          org_id?: string;
          property_id?: string;
          standard_rent?: number | null;
          status?: Database['public']['Enums']['rate_status'];
          tenancy_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'rate_decisions_invite_id_fkey';
            columns: ['invite_id'];
            isOneToOne: false;
            referencedRelation: 'invites';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'rate_decisions_org_id_property_id_tenancy_id_fkey';
            columns: ['org_id', 'property_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancies';
            referencedColumns: ['org_id', 'property_id', 'id'];
          },
          {
            foreignKeyName: 'rate_decisions_org_id_property_id_tenancy_id_fkey';
            columns: ['org_id', 'property_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancy_balances';
            referencedColumns: ['org_id', 'property_id', 'tenancy_id'];
          },
        ];
      };
      receipts: {
        Row: {
          id: string;
          issued_at: string;
          number: number;
          org_id: string;
          payment_id: string;
          property_id: string;
        };
        ComputedFields: never;
        Insert: {
          id?: string;
          issued_at?: string;
          number: number;
          org_id: string;
          payment_id: string;
          property_id: string;
        };
        Update: {
          id?: string;
          issued_at?: string;
          number?: number;
          org_id?: string;
          payment_id?: string;
          property_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'receipts_payment_id_fkey';
            columns: ['payment_id'];
            isOneToOne: true;
            referencedRelation: 'payments';
            referencedColumns: ['id'];
          },
        ];
      };
      referral_asks: {
        Row: {
          asked_at: string;
          asked_by: string;
          bed_id: string;
          id: string;
          opens_on: string;
          org_id: string;
          property_id: string;
          reward: number;
        };
        ComputedFields: never;
        Insert: {
          asked_at?: string;
          asked_by: string;
          bed_id: string;
          id?: string;
          opens_on: string;
          org_id: string;
          property_id: string;
          reward: number;
        };
        Update: {
          asked_at?: string;
          asked_by?: string;
          bed_id?: string;
          id?: string;
          opens_on?: string;
          org_id?: string;
          property_id?: string;
          reward?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'referral_asks_bed_id_fkey';
            columns: ['bed_id'];
            isOneToOne: false;
            referencedRelation: 'bed_status';
            referencedColumns: ['bed_id'];
          },
          {
            foreignKeyName: 'referral_asks_bed_id_fkey';
            columns: ['bed_id'];
            isOneToOne: false;
            referencedRelation: 'beds';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'referral_asks_org_id_property_id_fkey';
            columns: ['org_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['org_id', 'id'];
          },
        ];
      };
      rent_proofs: {
        Row: {
          created_at: string;
          deleted_at: string | null;
          deleting_at: string | null;
          id: string;
          invoice_id: string;
          org_id: string;
          request_id: string | null;
          status: string;
          storage_path: string;
          tenancy_id: string;
          uploaded_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          deleted_at?: string | null;
          deleting_at?: string | null;
          id?: string;
          invoice_id: string;
          org_id: string;
          request_id?: string | null;
          status?: string;
          storage_path: string;
          tenancy_id: string;
          uploaded_at?: string | null;
        };
        Update: {
          created_at?: string;
          deleted_at?: string | null;
          deleting_at?: string | null;
          id?: string;
          invoice_id?: string;
          org_id?: string;
          request_id?: string | null;
          status?: string;
          storage_path?: string;
          tenancy_id?: string;
          uploaded_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'rent_proofs_org_id_invoice_id_fkey';
            columns: ['org_id', 'invoice_id'];
            isOneToOne: false;
            referencedRelation: 'bill_status';
            referencedColumns: ['org_id', 'invoice_id'];
          },
          {
            foreignKeyName: 'rent_proofs_org_id_invoice_id_fkey';
            columns: ['org_id', 'invoice_id'];
            isOneToOne: false;
            referencedRelation: 'invoice_balances';
            referencedColumns: ['org_id', 'id'];
          },
          {
            foreignKeyName: 'rent_proofs_org_id_invoice_id_fkey';
            columns: ['org_id', 'invoice_id'];
            isOneToOne: false;
            referencedRelation: 'invoices';
            referencedColumns: ['org_id', 'id'];
          },
          {
            foreignKeyName: 'rent_proofs_org_id_request_id_fkey';
            columns: ['org_id', 'request_id'];
            isOneToOne: false;
            referencedRelation: 'rent_requests';
            referencedColumns: ['org_id', 'id'];
          },
          {
            foreignKeyName: 'rent_proofs_org_id_tenancy_id_fkey';
            columns: ['org_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancies';
            referencedColumns: ['org_id', 'id'];
          },
          {
            foreignKeyName: 'rent_proofs_org_id_tenancy_id_fkey';
            columns: ['org_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancy_balances';
            referencedColumns: ['org_id', 'tenancy_id'];
          },
        ];
      };
      rent_requests: {
        Row: {
          asked_at: string | null;
          asked_reason: string | null;
          cash_amount: number | null;
          cash_at: string | null;
          cash_by: string | null;
          cash_confirmed_at: string | null;
          claimed_at: string | null;
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          disputed_at: string | null;
          flag_note: string | null;
          flag_reason: string | null;
          flagged_at: string | null;
          id: string;
          invoice_id: string;
          org_id: string;
          property_id: string;
          replied_at: string | null;
          replied_by: string | null;
          reply_closed: boolean | null;
          reply_note: string | null;
          screenshots: number;
          sent_at: string | null;
          status: string;
          tenancy_id: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          asked_at?: string | null;
          asked_reason?: string | null;
          cash_amount?: number | null;
          cash_at?: string | null;
          cash_by?: string | null;
          cash_confirmed_at?: string | null;
          claimed_at?: string | null;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          disputed_at?: string | null;
          flag_note?: string | null;
          flag_reason?: string | null;
          flagged_at?: string | null;
          id?: string;
          invoice_id: string;
          org_id: string;
          property_id: string;
          replied_at?: string | null;
          replied_by?: string | null;
          reply_closed?: boolean | null;
          reply_note?: string | null;
          screenshots?: number;
          sent_at?: string | null;
          status?: string;
          tenancy_id: string;
          version?: number;
        };
        Update: {
          asked_at?: string | null;
          asked_reason?: string | null;
          cash_amount?: number | null;
          cash_at?: string | null;
          cash_by?: string | null;
          cash_confirmed_at?: string | null;
          claimed_at?: string | null;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          disputed_at?: string | null;
          flag_note?: string | null;
          flag_reason?: string | null;
          flagged_at?: string | null;
          id?: string;
          invoice_id?: string;
          org_id?: string;
          property_id?: string;
          replied_at?: string | null;
          replied_by?: string | null;
          reply_closed?: boolean | null;
          reply_note?: string | null;
          screenshots?: number;
          sent_at?: string | null;
          status?: string;
          tenancy_id?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'rent_requests_org_id_invoice_id_fkey';
            columns: ['org_id', 'invoice_id'];
            isOneToOne: false;
            referencedRelation: 'bill_status';
            referencedColumns: ['org_id', 'invoice_id'];
          },
          {
            foreignKeyName: 'rent_requests_org_id_invoice_id_fkey';
            columns: ['org_id', 'invoice_id'];
            isOneToOne: false;
            referencedRelation: 'invoice_balances';
            referencedColumns: ['org_id', 'id'];
          },
          {
            foreignKeyName: 'rent_requests_org_id_invoice_id_fkey';
            columns: ['org_id', 'invoice_id'];
            isOneToOne: false;
            referencedRelation: 'invoices';
            referencedColumns: ['org_id', 'id'];
          },
          {
            foreignKeyName: 'rent_requests_org_id_property_id_tenancy_id_fkey';
            columns: ['org_id', 'property_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancies';
            referencedColumns: ['org_id', 'property_id', 'id'];
          },
          {
            foreignKeyName: 'rent_requests_org_id_property_id_tenancy_id_fkey';
            columns: ['org_id', 'property_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancy_balances';
            referencedColumns: ['org_id', 'property_id', 'tenancy_id'];
          },
        ];
      };
      resident_claims: {
        Row: {
          bed_id: string;
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          deposit_held: number | null;
          email: string | null;
          family_name: string | null;
          family_phone: string | null;
          family_relation: string | null;
          full_name: string;
          home_town: string | null;
          id: string;
          link_id: string;
          monthly_rent: number | null;
          org_id: string;
          paid_this_month: boolean | null;
          phone: string;
          property_id: string;
          source: string;
          status: Database['public']['Enums']['claim_status'];
          tenancy_id: string | null;
          updated_at: string;
          user_id: string | null;
          wa_agreed: boolean;
          work: string | null;
        };
        ComputedFields: never;
        Insert: {
          bed_id: string;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          deposit_held?: number | null;
          email?: string | null;
          family_name?: string | null;
          family_phone?: string | null;
          family_relation?: string | null;
          full_name: string;
          home_town?: string | null;
          id?: string;
          link_id: string;
          monthly_rent?: number | null;
          org_id: string;
          paid_this_month?: boolean | null;
          phone: string;
          property_id: string;
          source: string;
          status?: Database['public']['Enums']['claim_status'];
          tenancy_id?: string | null;
          updated_at?: string;
          user_id?: string | null;
          wa_agreed?: boolean;
          work?: string | null;
        };
        Update: {
          bed_id?: string;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          deposit_held?: number | null;
          email?: string | null;
          family_name?: string | null;
          family_phone?: string | null;
          family_relation?: string | null;
          full_name?: string;
          home_town?: string | null;
          id?: string;
          link_id?: string;
          monthly_rent?: number | null;
          org_id?: string;
          paid_this_month?: boolean | null;
          phone?: string;
          property_id?: string;
          source?: string;
          status?: Database['public']['Enums']['claim_status'];
          tenancy_id?: string | null;
          updated_at?: string;
          user_id?: string | null;
          wa_agreed?: boolean;
          work?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'resident_claims_org_id_link_id_fkey';
            columns: ['org_id', 'link_id'];
            isOneToOne: false;
            referencedRelation: 'residents_links';
            referencedColumns: ['org_id', 'id'];
          },
          {
            foreignKeyName: 'resident_claims_org_id_property_id_bed_id_fkey';
            columns: ['org_id', 'property_id', 'bed_id'];
            isOneToOne: false;
            referencedRelation: 'bed_status';
            referencedColumns: ['org_id', 'property_id', 'bed_id'];
          },
          {
            foreignKeyName: 'resident_claims_org_id_property_id_bed_id_fkey';
            columns: ['org_id', 'property_id', 'bed_id'];
            isOneToOne: false;
            referencedRelation: 'beds';
            referencedColumns: ['org_id', 'property_id', 'id'];
          },
          {
            foreignKeyName: 'resident_claims_org_id_tenancy_id_fkey';
            columns: ['org_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancies';
            referencedColumns: ['org_id', 'id'];
          },
          {
            foreignKeyName: 'resident_claims_org_id_tenancy_id_fkey';
            columns: ['org_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancy_balances';
            referencedColumns: ['org_id', 'tenancy_id'];
          },
        ];
      };
      residents_links: {
        Row: {
          closes_at: string;
          created_at: string;
          created_by: string;
          empty_bed_ids: string[];
          id: string;
          locked_at: string | null;
          locked_by: string | null;
          org_id: string;
          property_id: string;
          token_hash: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          closes_at: string;
          created_at?: string;
          created_by: string;
          empty_bed_ids?: string[];
          id?: string;
          locked_at?: string | null;
          locked_by?: string | null;
          org_id: string;
          property_id: string;
          token_hash: string;
          version?: number;
        };
        Update: {
          closes_at?: string;
          created_at?: string;
          created_by?: string;
          empty_bed_ids?: string[];
          id?: string;
          locked_at?: string | null;
          locked_by?: string | null;
          org_id?: string;
          property_id?: string;
          token_hash?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'residents_links_org_id_property_id_fkey';
            columns: ['org_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['org_id', 'id'];
          },
        ];
      };
      room_amenities: {
        Row: {
          amenity: string;
          created_at: string;
          org_id: string;
          property_id: string;
          room_id: string;
        };
        ComputedFields: never;
        Insert: {
          amenity: string;
          created_at?: string;
          org_id: string;
          property_id: string;
          room_id: string;
        };
        Update: {
          amenity?: string;
          created_at?: string;
          org_id?: string;
          property_id?: string;
          room_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'room_amenities_org_id_property_id_room_id_fkey';
            columns: ['org_id', 'property_id', 'room_id'];
            isOneToOne: false;
            referencedRelation: 'rooms';
            referencedColumns: ['org_id', 'property_id', 'id'];
          },
        ];
      };
      rooms: {
        Row: {
          created_at: string;
          floor_id: string;
          id: string;
          name: string;
          org_id: string;
          property_id: string;
          sort: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          floor_id: string;
          id?: string;
          name: string;
          org_id: string;
          property_id: string;
          sort?: number;
        };
        Update: {
          created_at?: string;
          floor_id?: string;
          id?: string;
          name?: string;
          org_id?: string;
          property_id?: string;
          sort?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'rooms_org_id_property_id_floor_id_fkey';
            columns: ['org_id', 'property_id', 'floor_id'];
            isOneToOne: false;
            referencedRelation: 'floors';
            referencedColumns: ['org_id', 'property_id', 'id'];
          },
        ];
      };
      settlements: {
        Row: {
          created_at: string;
          created_by: string;
          deductions: number;
          deductions_invoice_id: string | null;
          dues: number;
          from_deposit: number;
          held: number;
          id: string;
          org_id: string;
          property_id: string;
          refund: number;
          refund_method: string;
          refund_ref: string | null;
          settled_on: string;
          still_owed: number;
          tenancy_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by: string;
          deductions: number;
          deductions_invoice_id?: string | null;
          dues: number;
          from_deposit: number;
          held: number;
          id?: string;
          org_id: string;
          property_id: string;
          refund: number;
          refund_method: string;
          refund_ref?: string | null;
          settled_on: string;
          still_owed: number;
          tenancy_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          deductions?: number;
          deductions_invoice_id?: string | null;
          dues?: number;
          from_deposit?: number;
          held?: number;
          id?: string;
          org_id?: string;
          property_id?: string;
          refund?: number;
          refund_method?: string;
          refund_ref?: string | null;
          settled_on?: string;
          still_owed?: number;
          tenancy_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'settlements_org_id_deductions_invoice_id_fkey';
            columns: ['org_id', 'deductions_invoice_id'];
            isOneToOne: false;
            referencedRelation: 'bill_status';
            referencedColumns: ['org_id', 'invoice_id'];
          },
          {
            foreignKeyName: 'settlements_org_id_deductions_invoice_id_fkey';
            columns: ['org_id', 'deductions_invoice_id'];
            isOneToOne: false;
            referencedRelation: 'invoice_balances';
            referencedColumns: ['org_id', 'id'];
          },
          {
            foreignKeyName: 'settlements_org_id_deductions_invoice_id_fkey';
            columns: ['org_id', 'deductions_invoice_id'];
            isOneToOne: false;
            referencedRelation: 'invoices';
            referencedColumns: ['org_id', 'id'];
          },
          {
            foreignKeyName: 'settlements_org_id_property_id_tenancy_id_fkey';
            columns: ['org_id', 'property_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancies';
            referencedColumns: ['org_id', 'property_id', 'id'];
          },
          {
            foreignKeyName: 'settlements_org_id_property_id_tenancy_id_fkey';
            columns: ['org_id', 'property_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancy_balances';
            referencedColumns: ['org_id', 'property_id', 'tenancy_id'];
          },
        ];
      };
      staff_invites: {
        Row: {
          accepted_at: string | null;
          accepted_by: string | null;
          created_at: string;
          email: string | null;
          expires_at: string;
          full_name: string | null;
          id: string;
          invited_by: string;
          org_id: string;
          phone: string | null;
          property_ids: string[];
          role: Database['public']['Enums']['membership_role'];
          status: Database['public']['Enums']['invite_status'];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          accepted_at?: string | null;
          accepted_by?: string | null;
          created_at?: string;
          email?: string | null;
          expires_at?: string;
          full_name?: string | null;
          id?: string;
          invited_by: string;
          org_id: string;
          phone?: string | null;
          property_ids?: string[];
          role?: Database['public']['Enums']['membership_role'];
          status?: Database['public']['Enums']['invite_status'];
          updated_at?: string;
        };
        Update: {
          accepted_at?: string | null;
          accepted_by?: string | null;
          created_at?: string;
          email?: string | null;
          expires_at?: string;
          full_name?: string | null;
          id?: string;
          invited_by?: string;
          org_id?: string;
          phone?: string | null;
          property_ids?: string[];
          role?: Database['public']['Enums']['membership_role'];
          status?: Database['public']['Enums']['invite_status'];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'staff_invites_org_id_fkey';
            columns: ['org_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
        ];
      };
      standard_rents: {
        Row: {
          beds_per_room: number;
          org_id: string;
          property_id: string;
          rent: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          beds_per_room: number;
          org_id: string;
          property_id: string;
          rent: number;
          updated_at?: string;
        };
        Update: {
          beds_per_room?: number;
          org_id?: string;
          property_id?: string;
          rent?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'standard_rents_org_id_property_id_fkey';
            columns: ['org_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['org_id', 'id'];
          },
        ];
      };
      tenancies: {
        Row: {
          bill_from: string | null;
          created_at: string;
          created_by: string;
          id: string;
          join_date: string;
          move_out_date: string | null;
          notice_given_on: string | null;
          notice_request_on: string | null;
          notice_requested_at: string | null;
          org_id: string;
          property_id: string;
          status: Database['public']['Enums']['tenancy_status'];
          tenant_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          bill_from?: string | null;
          created_at?: string;
          created_by: string;
          id?: string;
          join_date: string;
          move_out_date?: string | null;
          notice_given_on?: string | null;
          notice_request_on?: string | null;
          notice_requested_at?: string | null;
          org_id: string;
          property_id: string;
          status?: Database['public']['Enums']['tenancy_status'];
          tenant_id: string;
          updated_at?: string;
        };
        Update: {
          bill_from?: string | null;
          created_at?: string;
          created_by?: string;
          id?: string;
          join_date?: string;
          move_out_date?: string | null;
          notice_given_on?: string | null;
          notice_request_on?: string | null;
          notice_requested_at?: string | null;
          org_id?: string;
          property_id?: string;
          status?: Database['public']['Enums']['tenancy_status'];
          tenant_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'tenancies_org_id_property_id_fkey';
            columns: ['org_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['org_id', 'id'];
          },
          {
            foreignKeyName: 'tenancies_org_id_tenant_id_fkey';
            columns: ['org_id', 'tenant_id'];
            isOneToOne: false;
            referencedRelation: 'tenants';
            referencedColumns: ['org_id', 'id'];
          },
        ];
      };
      tenancy_terms: {
        Row: {
          add_ons: NonNullable<Json>;
          created_at: string;
          created_by: string;
          effective_from: string;
          id: string;
          monthly_rent: number;
          org_id: string;
          tenancy_id: string;
        };
        ComputedFields: never;
        Insert: {
          add_ons?: NonNullable<Json>;
          created_at?: string;
          created_by: string;
          effective_from: string;
          id?: string;
          monthly_rent: number;
          org_id: string;
          tenancy_id: string;
        };
        Update: {
          add_ons?: NonNullable<Json>;
          created_at?: string;
          created_by?: string;
          effective_from?: string;
          id?: string;
          monthly_rent?: number;
          org_id?: string;
          tenancy_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'tenancy_terms_org_id_tenancy_id_fkey';
            columns: ['org_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancies';
            referencedColumns: ['org_id', 'id'];
          },
          {
            foreignKeyName: 'tenancy_terms_org_id_tenancy_id_fkey';
            columns: ['org_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancy_balances';
            referencedColumns: ['org_id', 'tenancy_id'];
          },
        ];
      };
      tenant_links: {
        Row: {
          created_at: string;
          created_by: string;
          id: string;
          org_id: string;
          revoked_at: string | null;
          tenancy_id: string;
          token_hash: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by: string;
          id?: string;
          org_id: string;
          revoked_at?: string | null;
          tenancy_id: string;
          token_hash: string;
          version: number;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          id?: string;
          org_id?: string;
          revoked_at?: string | null;
          tenancy_id?: string;
          token_hash?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'tenant_links_org_id_tenancy_id_fkey';
            columns: ['org_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancies';
            referencedColumns: ['org_id', 'id'];
          },
          {
            foreignKeyName: 'tenant_links_org_id_tenancy_id_fkey';
            columns: ['org_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancy_balances';
            referencedColumns: ['org_id', 'tenancy_id'];
          },
        ];
      };
      tenants: {
        Row: {
          created_at: string;
          created_by: string;
          email: string | null;
          family_name: string | null;
          family_phone: string | null;
          family_relation: string | null;
          full_name: string;
          home_town: string | null;
          id: string;
          org_id: string;
          phone: string;
          updated_at: string;
          user_id: string | null;
          work: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by: string;
          email?: string | null;
          family_name?: string | null;
          family_phone?: string | null;
          family_relation?: string | null;
          full_name: string;
          home_town?: string | null;
          id?: string;
          org_id: string;
          phone: string;
          updated_at?: string;
          user_id?: string | null;
          work?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          email?: string | null;
          family_name?: string | null;
          family_phone?: string | null;
          family_relation?: string | null;
          full_name?: string;
          home_town?: string | null;
          id?: string;
          org_id?: string;
          phone?: string;
          updated_at?: string;
          user_id?: string | null;
          work?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'tenants_org_id_fkey';
            columns: ['org_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
        ];
      };
      wa_figure_checks: {
        Row: {
          checked: number;
          checked_at: string;
          different: NonNullable<Json>;
          id: string;
          live: number;
        };
        ComputedFields: never;
        Insert: {
          checked: number;
          checked_at?: string;
          different?: NonNullable<Json>;
          id?: string;
          live: number;
        };
        Update: {
          checked?: number;
          checked_at?: string;
          different?: NonNullable<Json>;
          id?: string;
          live?: number;
        };
        Relationships: [];
      };
      wa_identities: {
        Row: {
          active_property_id: string | null;
          alerts_on: boolean;
          alerts_since: string;
          consent_at: string;
          created_at: string;
          disconnected_at: string | null;
          id: string;
          linked_at: string | null;
          user_id: string;
          wa_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          active_property_id?: string | null;
          alerts_on?: boolean;
          alerts_since?: string;
          consent_at: string;
          created_at?: string;
          disconnected_at?: string | null;
          id?: string;
          linked_at?: string | null;
          user_id: string;
          wa_id?: string | null;
        };
        Update: {
          active_property_id?: string | null;
          alerts_on?: boolean;
          alerts_since?: string;
          consent_at?: string;
          created_at?: string;
          disconnected_at?: string | null;
          id?: string;
          linked_at?: string | null;
          user_id?: string;
          wa_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'wa_identities_active_property_id_fkey';
            columns: ['active_property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['id'];
          },
        ];
      };
      wa_link_codes: {
        Row: {
          code_hash: string;
          created_at: string;
          expires_at: string;
          org_id: string;
          property_id: string;
          used_at: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          code_hash: string;
          created_at?: string;
          expires_at: string;
          org_id: string;
          property_id: string;
          used_at?: string | null;
          user_id: string;
        };
        Update: {
          code_hash?: string;
          created_at?: string;
          expires_at?: string;
          org_id?: string;
          property_id?: string;
          used_at?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'wa_link_codes_org_id_property_id_fkey';
            columns: ['org_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['org_id', 'id'];
          },
        ];
      };
      wa_messages: {
        Row: {
          about_id: string | null;
          attempts: number;
          body: string | null;
          created_at: string;
          dedupe_key: string | null;
          direction: string;
          emailed_at: string | null;
          error: string | null;
          first_try_at: string | null;
          id: string;
          identity_id: string | null;
          kind: string;
          matched_as: string | null;
          next_try_at: string | null;
          org_id: string | null;
          outcome: Json | null;
          params: Json | null;
          place_at: string | null;
          priority: number;
          property_id: string | null;
          reply_to: string | null;
          send_status: string | null;
          seq: number;
          stuck: boolean;
          template: string | null;
          tenancy_id: string | null;
          updated_at: string;
          wa_id: string;
          wa_message_id: string | null;
          work_status: string | null;
        };
        ComputedFields: never;
        Insert: {
          about_id?: string | null;
          attempts?: number;
          body?: string | null;
          created_at?: string;
          dedupe_key?: string | null;
          direction: string;
          emailed_at?: string | null;
          error?: string | null;
          first_try_at?: string | null;
          id?: string;
          identity_id?: string | null;
          kind: string;
          matched_as?: string | null;
          next_try_at?: string | null;
          org_id?: string | null;
          outcome?: Json | null;
          params?: Json | null;
          place_at?: string | null;
          priority?: number;
          property_id?: string | null;
          reply_to?: string | null;
          send_status?: string | null;
          seq?: never;
          stuck?: boolean;
          template?: string | null;
          tenancy_id?: string | null;
          updated_at?: string;
          wa_id: string;
          wa_message_id?: string | null;
          work_status?: string | null;
        };
        Update: {
          about_id?: string | null;
          attempts?: number;
          body?: string | null;
          created_at?: string;
          dedupe_key?: string | null;
          direction?: string;
          emailed_at?: string | null;
          error?: string | null;
          first_try_at?: string | null;
          id?: string;
          identity_id?: string | null;
          kind?: string;
          matched_as?: string | null;
          next_try_at?: string | null;
          org_id?: string | null;
          outcome?: Json | null;
          params?: Json | null;
          place_at?: string | null;
          priority?: number;
          property_id?: string | null;
          reply_to?: string | null;
          send_status?: string | null;
          seq?: never;
          stuck?: boolean;
          template?: string | null;
          tenancy_id?: string | null;
          updated_at?: string;
          wa_id?: string;
          wa_message_id?: string | null;
          work_status?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'wa_messages_identity_id_fkey';
            columns: ['identity_id'];
            isOneToOne: false;
            referencedRelation: 'wa_identities';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'wa_messages_org_id_property_id_fkey';
            columns: ['org_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['org_id', 'id'];
          },
          {
            foreignKeyName: 'wa_messages_reply_to_fkey';
            columns: ['reply_to'];
            isOneToOne: false;
            referencedRelation: 'wa_messages';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'wa_messages_tenancy_id_fkey';
            columns: ['tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'rent_proofs_due';
            referencedColumns: ['tenancy_id'];
          },
          {
            foreignKeyName: 'wa_messages_tenancy_id_fkey';
            columns: ['tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'wa_messages_tenancy_id_fkey';
            columns: ['tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancy_balances';
            referencedColumns: ['tenancy_id'];
          },
        ];
      };
      wa_pending_actions: {
        Row: {
          action: string;
          asked_by: string;
          cancelled_at: string | null;
          closed_by: string | null;
          created_at: string;
          details: NonNullable<Json>;
          done_at: string | null;
          expires_at: string;
          id: string;
          org_id: string;
          property_id: string;
          result: Json | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          asked_by: string;
          cancelled_at?: string | null;
          closed_by?: string | null;
          created_at?: string;
          details?: NonNullable<Json>;
          done_at?: string | null;
          expires_at: string;
          id?: string;
          org_id: string;
          property_id: string;
          result?: Json | null;
          user_id: string;
        };
        Update: {
          action?: string;
          asked_by?: string;
          cancelled_at?: string | null;
          closed_by?: string | null;
          created_at?: string;
          details?: NonNullable<Json>;
          done_at?: string | null;
          expires_at?: string;
          id?: string;
          org_id?: string;
          property_id?: string;
          result?: Json | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'wa_pending_actions_asked_by_fkey';
            columns: ['asked_by'];
            isOneToOne: true;
            referencedRelation: 'wa_messages';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'wa_pending_actions_closed_by_fkey';
            columns: ['closed_by'];
            isOneToOne: false;
            referencedRelation: 'wa_messages';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'wa_pending_actions_org_id_property_id_fkey';
            columns: ['org_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['org_id', 'id'];
          },
        ];
      };
      wa_pg_access: {
        Row: {
          created_at: string;
          org_id: string;
          property_id: string;
          role: Database['public']['Enums']['membership_role'];
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          org_id: string;
          property_id: string;
          role: Database['public']['Enums']['membership_role'];
          user_id: string;
        };
        Update: {
          created_at?: string;
          org_id?: string;
          property_id?: string;
          role?: Database['public']['Enums']['membership_role'];
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'wa_pg_access_org_id_property_id_fkey';
            columns: ['org_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['org_id', 'id'];
          },
        ];
      };
      wa_residents: {
        Row: {
          agreed_at: string;
          notice_version: string;
          org_id: string;
          stopped_at: string | null;
          tenant_id: string;
        };
        ComputedFields: never;
        Insert: {
          agreed_at?: string;
          notice_version: string;
          org_id: string;
          stopped_at?: string | null;
          tenant_id: string;
        };
        Update: {
          agreed_at?: string;
          notice_version?: string;
          org_id?: string;
          stopped_at?: string | null;
          tenant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'wa_residents_org_id_tenant_id_fkey';
            columns: ['org_id', 'tenant_id'];
            isOneToOne: false;
            referencedRelation: 'tenants';
            referencedColumns: ['org_id', 'id'];
          },
        ];
      };
      wa_settings: {
        Row: {
          approval_places: number;
          assistant_on: boolean;
          email_on: boolean;
          emails_a_day: number;
          id: boolean;
          messages_a_minute: number;
          messages_on: boolean;
          people_limit: number;
          warn_failures: number;
          warn_per_resident: number;
          warn_typed: number;
          warn_wait_minutes: number;
        };
        ComputedFields: never;
        Insert: {
          approval_places?: number;
          assistant_on?: boolean;
          email_on?: boolean;
          emails_a_day?: number;
          id?: boolean;
          messages_a_minute?: number;
          messages_on?: boolean;
          people_limit?: number;
          warn_failures?: number;
          warn_per_resident?: number;
          warn_typed?: number;
          warn_wait_minutes?: number;
        };
        Update: {
          approval_places?: number;
          assistant_on?: boolean;
          email_on?: boolean;
          emails_a_day?: number;
          id?: boolean;
          messages_a_minute?: number;
          messages_on?: boolean;
          people_limit?: number;
          warn_failures?: number;
          warn_per_resident?: number;
          warn_typed?: number;
          warn_wait_minutes?: number;
        };
        Relationships: [];
      };
      wa_view_codes: {
        Row: {
          code_hash: string;
          created_at: string;
          expires_at: string;
          message_id: string;
        };
        ComputedFields: never;
        Insert: {
          code_hash: string;
          created_at?: string;
          expires_at?: string;
          message_id: string;
        };
        Update: {
          code_hash?: string;
          created_at?: string;
          expires_at?: string;
          message_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'wa_view_codes_message_id_fkey';
            columns: ['message_id'];
            isOneToOne: false;
            referencedRelation: 'wa_messages';
            referencedColumns: ['id'];
          },
        ];
      };
      wa_warnings: {
        Row: {
          amount: number;
          created_at: string;
          id: string;
          kind: string;
          pg_ids: string[];
          sent_at: string | null;
          try_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          created_at?: string;
          id?: string;
          kind: string;
          pg_ids?: string[];
          sent_at?: string | null;
          try_at?: string;
        };
        Update: {
          amount?: number;
          created_at?: string;
          id?: string;
          kind?: string;
          pg_ids?: string[];
          sent_at?: string | null;
          try_at?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      bed_people: {
        Row: {
          bed: string;
          bed_id: string;
          id: string;
          joining_on: string | null;
          name: string;
          org_id: string;
          property_id: string;
          room: string;
          tenancy_id: string;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: 'bed_assignments_org_id_property_id_bed_id_fkey';
            columns: ['org_id', 'property_id', 'bed_id'];
            isOneToOne: false;
            referencedRelation: 'bed_status';
            referencedColumns: ['org_id', 'property_id', 'bed_id'];
          },
          {
            foreignKeyName: 'bed_assignments_org_id_property_id_bed_id_fkey';
            columns: ['org_id', 'property_id', 'bed_id'];
            isOneToOne: false;
            referencedRelation: 'beds';
            referencedColumns: ['org_id', 'property_id', 'id'];
          },
          {
            foreignKeyName: 'bed_assignments_org_id_property_id_tenancy_id_fkey';
            columns: ['org_id', 'property_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancies';
            referencedColumns: ['org_id', 'property_id', 'id'];
          },
          {
            foreignKeyName: 'bed_assignments_org_id_property_id_tenancy_id_fkey';
            columns: ['org_id', 'property_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancy_balances';
            referencedColumns: ['org_id', 'property_id', 'tenancy_id'];
          },
        ];
      };
      bed_status: {
        Row: {
          bed_id: string;
          in_bed_since: string | null;
          join_date: string | null;
          joining_on: string | null;
          label: string;
          leaving_on: string | null;
          next_tenancy_id: string | null;
          next_tenant_name: string | null;
          org_id: string;
          property_id: string;
          room_id: string;
          status: string | null;
          tenancy_id: string | null;
          tenant_name: string | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: 'beds_org_id_property_id_room_id_fkey';
            columns: ['org_id', 'property_id', 'room_id'];
            isOneToOne: false;
            referencedRelation: 'rooms';
            referencedColumns: ['org_id', 'property_id', 'id'];
          },
        ];
      };
      bill_status: {
        Row: {
          asked_at: string | null;
          asked_reason: string | null;
          cash: number | null;
          cash_at: string | null;
          cash_by: string | null;
          cash_confirmed_at: string | null;
          claimed_at: string | null;
          complete: boolean | null;
          created_at: string;
          disputed_at: string | null;
          due: number | null;
          due_date: string;
          flag_note: string | null;
          flag_reason: string | null;
          flagged_at: string | null;
          invoice_id: string;
          kind: Database['public']['Enums']['invoice_kind'];
          left_to_pay: number | null;
          month: string | null;
          org_id: string;
          owner_turn: boolean | null;
          paid: number | null;
          period_from: string | null;
          period_to: string | null;
          property_id: string;
          replied_at: string | null;
          replied_by: string | null;
          reply_closed: boolean | null;
          reply_note: string | null;
          request_id: string | null;
          rest: number | null;
          screenshots: number | null;
          sent_at: string | null;
          state: string | null;
          tenancy_id: string;
          total: number | null;
          version: number | null;
          waiting: number | null;
          assert_can_send: undefined | null;
          request_json: Json | null;
        };
        ComputedFields: 'assert_can_send' | 'request_json';
        Relationships: [
          {
            foreignKeyName: 'invoices_org_id_property_id_tenancy_id_fkey';
            columns: ['org_id', 'property_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancies';
            referencedColumns: ['org_id', 'property_id', 'id'];
          },
          {
            foreignKeyName: 'invoices_org_id_property_id_tenancy_id_fkey';
            columns: ['org_id', 'property_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancy_balances';
            referencedColumns: ['org_id', 'property_id', 'tenancy_id'];
          },
        ];
      };
      id_documents_due: {
        Row: {
          deleting_at: string | null;
          doc_id: string | null;
          left_on: string | null;
          org_id: string | null;
          property_id: string | null;
          reason: string | null;
          storage_path: string | null;
          tenancy_id: string | null;
          tenant_name: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      invoice_balances: {
        Row: {
          created_at: string;
          due_date: string;
          id: string;
          kind: Database['public']['Enums']['invoice_kind'];
          org_id: string;
          outstanding: number | null;
          paid_amount: number | null;
          period_from: string | null;
          period_to: string | null;
          property_id: string;
          tenancy_id: string;
          total: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: 'invoices_org_id_property_id_tenancy_id_fkey';
            columns: ['org_id', 'property_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancies';
            referencedColumns: ['org_id', 'property_id', 'id'];
          },
          {
            foreignKeyName: 'invoices_org_id_property_id_tenancy_id_fkey';
            columns: ['org_id', 'property_id', 'tenancy_id'];
            isOneToOne: false;
            referencedRelation: 'tenancy_balances';
            referencedColumns: ['org_id', 'property_id', 'tenancy_id'];
          },
        ];
      };
      rent_proofs_due: {
        Row: {
          deleting_at: string | null;
          left_on: string | null;
          org_id: string;
          proof_id: string;
          property_id: string;
          reason: string | null;
          storage_path: string;
          tenancy_id: string;
          tenant_name: string;
        };
        ComputedFields: never;
        Relationships: [];
      };
      staff_list: {
        Row: {
          created_at: string;
          email: string | null;
          full_name: string | null;
          membership_id: string;
          org_id: string;
          phone: string | null;
          property_ids: string[] | null;
          role: Database['public']['Enums']['membership_role'];
          user_id: string;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: 'memberships_org_id_fkey';
            columns: ['org_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
        ];
      };
      tenancy_balances: {
        Row: {
          advance: number | null;
          billed: number | null;
          due: number | null;
          oldest_due: string | null;
          org_id: string;
          paid: number | null;
          property_id: string;
          tenancy_id: string;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: 'tenancies_org_id_property_id_fkey';
            columns: ['org_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['org_id', 'id'];
          },
        ];
      };
      warden_cash: {
        Row: {
          amount: number | null;
          at: string | null;
          id: string | null;
          on_date: string | null;
          org_id: string | null;
          property_id: string | null;
          tenancy_id: string | null;
          warden_id: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
    };
    Functions: {
      accept_staff_invites: { Args: Record<PropertyKey, never>; Returns: number };
      add_charge: {
        Args: { p_amount: number; p_description: string; p_due_date: string; p_tenancy_id: string };
        Returns: string;
      };
      add_late_fee: {
        Args: { p_amount: number; p_as_of: string; p_invoice_id: string };
        Returns: string;
      };
      add_resident_claim: {
        Args: {
          p_bed_id: string;
          p_deposit_held: number;
          p_full_name: string;
          p_monthly_rent: number;
          p_paid_this_month: boolean;
          p_phone: string;
        };
        Returns: string;
      };
      add_rooms_bulk: {
        Args: { p_floor_name: string; p_property_id: string; p_rooms: Json };
        Returns: Json;
      };
      add_tenant: {
        Args: {
          p_add_ons?: Json;
          p_bed_id: string;
          p_email: string;
          p_full_name: string;
          p_join_date: string;
          p_monthly_rent: number;
          p_phone: string;
        };
        Returns: string;
      };
      approve_rent: {
        Args: { p_cash_only?: boolean; p_left: number; p_request_id: string; p_version: number };
        Returns: Json;
      };
      approve_tenancy: {
        Args: { p_deposit?: number; p_monthly_rent: number; p_tenancy_id: string };
        Returns: undefined;
      };
      ask_rent_again: {
        Args: { p_reason: string; p_request_id: string; p_version: number };
        Returns: string;
      };
      assert_can_send: {
        Args: {
          b: Omit<
            Database['public']['Views']['bill_status']['Row'],
            Database['public']['Views']['bill_status']['ComputedFields']
          >;
        };
        Returns: undefined;
      };
      assert_properties_in_org: {
        Args: { p_org_id: string; p_property_ids: string[] };
        Returns: undefined;
      };
      assert_rent: { Args: { p_add_ons: Json; p_monthly_rent: number }; Returns: undefined };
      assert_whole_rupees: { Args: { p_amount: number; p_label: string }; Returns: undefined };
      attach_enquiry_link: { Args: { p_id: string; p_link_token: string }; Returns: undefined };
      auth_is_owner: { Args: { p_org_id: string }; Returns: boolean };
      auth_org_ids: { Args: Record<PropertyKey, never>; Returns: string[] };
      auth_property_ids: { Args: { p_org_id: string }; Returns: string[] };
      bed_opens_on: { Args: { p_bed_id: string }; Returns: string };
      begin_id_deletion: {
        Args: { p_property_id: string };
        Returns: {
          claim_id: string | null;
          content_type: string | null;
          created_at: string;
          deleted_at: string | null;
          deleting_at: string | null;
          doc_type: Database['public']['Enums']['id_doc_type'];
          id: string;
          org_id: string;
          reject_reason: string | null;
          size_bytes: number | null;
          status: Database['public']['Enums']['id_doc_status'];
          storage_path: string;
          tenancy_id: string | null;
          uploaded_at: string | null;
        }[];
        SetofOptions: {
          from: '*';
          to: 'id_documents';
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      begin_proof_deletion: {
        Args: { p_property_id: string };
        Returns: {
          proof_id: string;
          storage_path: string;
        }[];
      };
      bill_name: {
        Args: {
          p_due: string;
          p_kind: Database['public']['Enums']['invoice_kind'];
          p_period_from: string;
        };
        Returns: Json;
      };
      bill_now: {
        Args: { p_invoice_id: string };
        Returns: {
          asked_at: string | null;
          asked_reason: string | null;
          cash: number | null;
          cash_at: string | null;
          cash_by: string | null;
          cash_confirmed_at: string | null;
          claimed_at: string | null;
          complete: boolean | null;
          created_at: string;
          disputed_at: string | null;
          due: number | null;
          due_date: string;
          flag_note: string | null;
          flag_reason: string | null;
          flagged_at: string | null;
          invoice_id: string;
          kind: Database['public']['Enums']['invoice_kind'];
          left_to_pay: number | null;
          month: string | null;
          org_id: string;
          owner_turn: boolean | null;
          paid: number | null;
          period_from: string | null;
          period_to: string | null;
          property_id: string;
          replied_at: string | null;
          replied_by: string | null;
          reply_closed: boolean | null;
          reply_note: string | null;
          request_id: string | null;
          rest: number | null;
          screenshots: number | null;
          sent_at: string | null;
          state: string | null;
          tenancy_id: string;
          total: number | null;
          version: number | null;
          waiting: number | null;
        };
        SetofOptions: {
          from: '*';
          to: 'bill_status';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      cancel_application: { Args: { p_tenancy_id: string }; Returns: undefined };
      cancel_line: { Args: { p_line_id: string; p_reason: string }; Returns: string };
      change_bill: {
        Args: {
          p_bills?: Json;
          p_from?: string;
          p_invoice_id: string;
          p_remove_late_fee: boolean;
          p_rent?: number;
          p_seen_total: number;
          p_tenancy_id: string;
        };
        Returns: undefined;
      };
      change_rent: {
        Args: {
          p_add_ons?: Json;
          p_effective_from: string;
          p_monthly_rent: number;
          p_tenancy_id: string;
        };
        Returns: string;
      };
      clean_complaint_note: { Args: { p_max: number; p_note: string }; Returns: string };
      close_empty_requests: { Args: { p_tenancy_id: string }; Returns: undefined };
      confirm_cash_handover: { Args: { p_id: string }; Returns: number };
      confirm_claim: {
        Args: {
          p_claim_id: string;
          p_deposit_held: number;
          p_monthly_rent: number;
          p_paid_this_month: boolean;
        };
        Returns: undefined;
      };
      create_bed_link: {
        Args: {
          p_amenities?: string[];
          p_bed_id: string;
          p_deposit: number;
          p_full_name?: string;
          p_join_date: string;
          p_monthly_rent: number;
          p_phone?: string;
        };
        Returns: string;
      };
      create_organization: { Args: { p_name: string }; Returns: string };
      create_owner_account: {
        Args: { p_area_city: string; p_full_name: string; p_pg_name: string };
        Returns: string;
      };
      create_property: {
        Args: { p_address: string; p_city: string; p_name: string; p_org_id: string };
        Returns: string;
      };
      create_rent_invoice: {
        Args: {
          p_due_date: string;
          p_lines: Json;
          p_period_from: string;
          p_period_to: string;
          p_tenancy_id: string;
        };
        Returns: string;
      };
      decide_payment: {
        Args: { p_confirm: boolean; p_payment_id: string; p_reason?: string };
        Returns: undefined;
      };
      decide_rate: { Args: { p_approve: boolean; p_decision_id: string }; Returns: undefined };
      deposit_held: { Args: { p_tenancy_id: string }; Returns: number };
      dismiss_notice_request: { Args: { p_tenancy_id: string }; Returns: undefined };
      enquiry_opt_in_wording: { Args: { p_pg_name: string }; Returns: string };
      enquiry_token: { Args: { p_property_id: string }; Returns: string };
      enquiry_view: { Args: { p_token: string }; Returns: Json };
      ensure_audit_partition: { Args: { p_month: string }; Returns: undefined };
      fill_bed_view: { Args: { p_bed_id: string }; Returns: Json };
      finish_id_deletion: { Args: { p_doc_ids: string[] }; Returns: number };
      finish_proof_deletion: { Args: { p_proof_ids: string[] }; Returns: number };
      first_name: { Args: { p_user: string }; Returns: string };
      flag_rent: {
        Args: { p_note?: string; p_reason: string; p_request_id: string; p_version: number };
        Returns: undefined;
      };
      founder_failed: {
        Args: { p_day: string; p_page: number; p_pg: string; p_type: string };
        Returns: Json;
      };
      founder_not_understood: { Args: Record<PropertyKey, never>; Returns: Json };
      founder_overview: { Args: Record<PropertyKey, never>; Returns: Json };
      founder_pgs: { Args: { p_page: number; p_search: string }; Returns: Json };
      founder_switch: {
        Args: { p_on: boolean; p_part: string; p_property_id: string };
        Returns: undefined;
      };
      founder_try_again: { Args: { p_id: string }; Returns: string };
      go_live: { Args: { p_property_id: string }; Returns: undefined };
      id_delete_allowed: { Args: { p_name: string }; Returns: boolean };
      id_deletion_due: {
        Args: { p_property_id: string };
        Returns: {
          doc_id: string;
          left_on: string;
          reason: string;
          tenancy_id: string;
          tenant_name: string;
        }[];
      };
      id_upload_allowed: { Args: { p_name: string }; Returns: boolean };
      id_view_allowed: { Args: { p_name: string }; Returns: boolean };
      invite_for_token: {
        Args: { p_token: string };
        Returns: {
          bed_id: string;
          created_at: string;
          created_by: string;
          created_role: string;
          deposit: number | null;
          expires_at: string;
          full_name: string | null;
          id: string;
          join_date: string;
          monthly_rent: number | null;
          needs_ok: boolean;
          org_id: string;
          phone: string | null;
          property_id: string;
          revoked_at: string | null;
          standard_rent: number | null;
          tenancy_id: string | null;
          token_hash: string;
          used_at: string | null;
        };
        SetofOptions: {
          from: '*';
          to: 'invites';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      invite_staff: {
        Args: { p_org_id: string; p_phone: string; p_property_ids: string[] };
        Returns: string;
      };
      invite_staff_email: {
        Args: { p_email: string; p_full_name?: string; p_org_id: string; p_property_ids: string[] };
        Returns: string;
      };
      is_valid_email: { Args: { p_email: string }; Returns: boolean };
      join_bed: {
        Args: {
          p_accepted: boolean;
          p_doc_type: Database['public']['Enums']['id_doc_type'];
          p_family_name: string;
          p_family_phone: string;
          p_family_relation: string;
          p_full_name: string;
          p_home_town: string;
          p_notice_version: string;
          p_phone: string;
          p_token: string;
          p_whatsapp?: boolean;
          p_work: string;
        };
        Returns: Json;
      };
      join_view: { Args: { p_token: string }; Returns: Json };
      link_token_for: {
        Args: { p_org_id: string; p_tenancy_id: string; p_version: number };
        Returns: string;
      };
      lock_bill: {
        Args: { p_invoice_id: string };
        Returns: {
          created_at: string;
          created_by: string;
          due_date: string;
          id: string;
          kind: Database['public']['Enums']['invoice_kind'];
          org_id: string;
          period_from: string | null;
          period_to: string | null;
          property_id: string;
          tenancy_id: string;
        };
        SetofOptions: {
          from: '*';
          to: 'invoices';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      lock_residents: { Args: { p_property_id: string }; Returns: number };
      log_export: { Args: { p_kind: string; p_property_id: string }; Returns: undefined };
      log_id_view: { Args: { p_doc_id: string }; Returns: string };
      log_proof_view: { Args: { p_request_id: string }; Returns: string[] };
      log_tenant_pdf: {
        Args: { p_tenancy_id: string };
        Returns: {
          content_type: string;
          doc_id: string;
          doc_type: Database['public']['Enums']['id_doc_type'];
          storage_path: string;
        }[];
      };
      mark_bed_empty: { Args: { p_bed_id: string; p_empty: boolean }; Returns: undefined };
      mark_claim_id_uploaded: { Args: { p_doc_id: string }; Returns: undefined };
      mark_join_id_uploaded: { Args: { p_doc_id: string }; Returns: undefined };
      mark_welcomed: { Args: { p_membership_id: string }; Returns: undefined };
      move_tenant: {
        Args: { p_from: string; p_new_bed_id: string; p_tenancy_id: string };
        Returns: string;
      };
      my_stay_token: { Args: { p_tenancy_id: string }; Returns: string };
      my_stays: {
        Args: Record<PropertyKey, never>;
        Returns: {
          bed: string;
          current: boolean;
          join_date: string;
          move_out_date: string;
          pg_name: string;
          room: string;
          tenancy_id: string;
        }[];
      };
      my_undelivered_alerts: { Args: { p_property_id: string }; Returns: Json };
      my_wa_links: { Args: { p_property_id: string }; Returns: Json };
      note_bed_alert: { Args: { p_bed_id: string; p_enquiry_id: string }; Returns: undefined };
      note_bill: {
        Args: {
          p_amount?: number;
          p_details?: Json;
          p_invoice_id: string;
          p_kind: string;
          p_note?: string;
          p_request_id: string;
          p_role: string;
        };
        Returns: string;
      };
      note_referral_ask: { Args: { p_bed_id: string; p_reward: number }; Returns: undefined };
      note_reminders: { Args: { p_tenancy_ids: string[] }; Returns: undefined };
      open_link_for_claim: {
        Args: { p_claim_id: string };
        Returns: {
          bed_id: string;
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          deposit_held: number | null;
          email: string | null;
          family_name: string | null;
          family_phone: string | null;
          family_relation: string | null;
          full_name: string;
          home_town: string | null;
          id: string;
          link_id: string;
          monthly_rent: number | null;
          org_id: string;
          paid_this_month: boolean | null;
          phone: string;
          property_id: string;
          source: string;
          status: Database['public']['Enums']['claim_status'];
          tenancy_id: string | null;
          updated_at: string;
          user_id: string | null;
          wa_agreed: boolean;
          work: string | null;
        };
        SetofOptions: {
          from: '*';
          to: 'resident_claims';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      open_rent_request: {
        Args: {
          i: Omit<
            Database['public']['Tables']['invoices']['Row'],
            Database['public']['Tables']['invoices']['ComputedFields']
          >;
        };
        Returns: string;
      };
      open_residents_link: { Args: { p_property_id: string }; Returns: undefined };
      owner_bed: {
        Args: { p_bed_id: string };
        Returns: {
          blocked: boolean;
          blocked_reason: string | null;
          created_at: string;
          id: string;
          label: string;
          org_id: string;
          property_id: string;
          room_id: string;
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'beds';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      owner_bill: { Args: { p_invoice_id: string }; Returns: Json };
      owner_received_cash: {
        Args: { p_amount: number; p_invoice_id: string; p_left: number };
        Returns: string;
      };
      owner_request: {
        Args: { p_request_id: string; p_version: number };
        Returns: {
          asked_at: string | null;
          asked_reason: string | null;
          cash_amount: number | null;
          cash_at: string | null;
          cash_by: string | null;
          cash_confirmed_at: string | null;
          claimed_at: string | null;
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          disputed_at: string | null;
          flag_note: string | null;
          flag_reason: string | null;
          flagged_at: string | null;
          id: string;
          invoice_id: string;
          org_id: string;
          property_id: string;
          replied_at: string | null;
          replied_by: string | null;
          reply_closed: boolean | null;
          reply_note: string | null;
          screenshots: number;
          sent_at: string | null;
          status: string;
          tenancy_id: string;
          version: number;
        };
        SetofOptions: {
          from: '*';
          to: 'rent_requests';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      payments_to_check: { Args: { p_property_id: string }; Returns: number };
      pending_tenancy_for_owner: {
        Args: { p_tenancy_id: string };
        Returns: {
          bill_from: string | null;
          created_at: string;
          created_by: string;
          id: string;
          join_date: string;
          move_out_date: string | null;
          notice_given_on: string | null;
          notice_request_on: string | null;
          notice_requested_at: string | null;
          org_id: string;
          property_id: string;
          status: Database['public']['Enums']['tenancy_status'];
          tenant_id: string;
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'tenancies';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      pg_has_warden: { Args: { p_property_id: string }; Returns: boolean };
      proof_delete_allowed: { Args: { p_name: string }; Returns: boolean };
      proof_upload_allowed: { Args: { p_name: string }; Returns: boolean };
      proof_view_allowed: { Args: { p_name: string }; Returns: boolean };
      receipt_view: { Args: { p_payment_id: string; p_token?: string }; Returns: Json };
      record_cash_handover: {
        Args: { p_handed_on: string; p_items: Json; p_note?: string; p_property_id: string };
        Returns: string;
      };
      record_payment: {
        Args: {
          p_amount: number;
          p_method: Database['public']['Enums']['payment_method'];
          p_note?: string;
          p_paid_on: string;
          p_tenancy_id: string;
          p_upi_ref: string;
        };
        Returns: string;
      };
      reject_claim: { Args: { p_claim_id: string }; Returns: undefined };
      remove_staff: { Args: { p_membership_id: string }; Returns: undefined };
      rent_bills: { Args: { p_property_id: string }; Returns: Json };
      rent_desk: { Args: { p_month?: string; p_property_id: string }; Returns: Json };
      rent_month: {
        Args: { p_month: string; p_property_id: string };
        Returns: {
          billed: number;
          cash: number;
          collected: number;
          due: number;
          online: number;
          people: number;
          waiting: number;
        }[];
      };
      rent_owed: {
        Args: { p_property_id: string };
        Returns: {
          bed: string;
          due: number;
          name: string;
          oldest_due: string;
          overdue: number;
          room: string;
          tenancy_id: string;
        }[];
      };
      rent_request_changed: {
        Args: { p_request_id: string; p_role: string };
        Returns: {
          asked_at: string | null;
          asked_reason: string | null;
          cash: number | null;
          cash_at: string | null;
          cash_by: string | null;
          cash_confirmed_at: string | null;
          claimed_at: string | null;
          complete: boolean | null;
          created_at: string;
          disputed_at: string | null;
          due: number | null;
          due_date: string;
          flag_note: string | null;
          flag_reason: string | null;
          flagged_at: string | null;
          invoice_id: string;
          kind: Database['public']['Enums']['invoice_kind'];
          left_to_pay: number | null;
          month: string | null;
          org_id: string;
          owner_turn: boolean | null;
          paid: number | null;
          period_from: string | null;
          period_to: string | null;
          property_id: string;
          replied_at: string | null;
          replied_by: string | null;
          reply_closed: boolean | null;
          reply_note: string | null;
          request_id: string | null;
          rest: number | null;
          screenshots: number | null;
          sent_at: string | null;
          state: string | null;
          tenancy_id: string;
          total: number | null;
          version: number | null;
          waiting: number | null;
        };
        SetofOptions: {
          from: '*';
          to: 'bill_status';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      rent_view: { Args: { p_property_id: string }; Returns: Json };
      reopen_claim: { Args: { p_claim_id: string }; Returns: undefined };
      reopen_complaint_for: {
        Args: { p_complaint_id: string; p_note: string; p_tenancy_id: string };
        Returns: undefined;
      };
      request_id_reupload: { Args: { p_reason: string; p_tenancy_id: string }; Returns: undefined };
      request_json: {
        Args: {
          s: Omit<
            Database['public']['Views']['bill_status']['Row'],
            Database['public']['Views']['bill_status']['ComputedFields']
          >;
        };
        Returns: Json;
      };
      require_founder: { Args: Record<PropertyKey, never>; Returns: undefined };
      require_owner: { Args: { p_org_id: string }; Returns: undefined };
      require_pg_owner: { Args: { p_property_id: string }; Returns: string };
      require_pg_staff: { Args: { p_property_id: string }; Returns: string };
      resend_join_id: {
        Args: { p_doc_type: Database['public']['Enums']['id_doc_type']; p_token: string };
        Returns: Json;
      };
      residents_link_for_token: {
        Args: { p_token: string };
        Returns: {
          closes_at: string;
          created_at: string;
          created_by: string;
          empty_bed_ids: string[];
          id: string;
          locked_at: string | null;
          locked_by: string | null;
          org_id: string;
          property_id: string;
          token_hash: string;
          version: number;
        };
        SetofOptions: {
          from: '*';
          to: 'residents_links';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      residents_link_token: { Args: { p_property_id: string }; Returns: string };
      residents_link_view: { Args: { p_token: string }; Returns: Json };
      residents_token_for: {
        Args: { p_org_id: string; p_property_id: string; p_version: number };
        Returns: string;
      };
      residents_week_deposit_months: { Args: { p_property_id: string }; Returns: number };
      revoke_invite: { Args: { p_invite_id: string }; Returns: undefined };
      revoke_staff_invite: { Args: { p_invite_id: string }; Returns: undefined };
      revoke_tenant_link: { Args: { p_tenancy_id: string }; Returns: undefined };
      save_pg_details: {
        Args: {
          p_name: string;
          p_org_id: string;
          p_place: string;
          p_property_id: string;
          p_type: Database['public']['Enums']['pg_type'];
          p_upi?: string;
        };
        Returns: string;
      };
      set_enquiry_status: {
        Args: {
          p_id: string;
          p_status: Database['public']['Enums']['enquiry_status'];
          p_visit_on?: string;
        };
        Returns: undefined;
      };
      set_move_out: { Args: { p_date: string; p_tenancy_id: string }; Returns: undefined };
      set_my_wa_alerts: { Args: { p_on: boolean }; Returns: undefined };
      set_request_cash: {
        Args: {
          b: Omit<
            Database['public']['Views']['bill_status']['Row'],
            Database['public']['Views']['bill_status']['ComputedFields']
          >;
          p_amount: number;
          p_on: string;
          p_request_id: string;
        };
        Returns: boolean;
      };
      set_self_managed: { Args: { p_property_id: string; p_self: boolean }; Returns: undefined };
      set_setup_step: { Args: { p_property_id: string; p_step: number }; Returns: undefined };
      set_staff_properties: {
        Args: { p_membership_id: string; p_property_ids: string[] };
        Returns: undefined;
      };
      set_standard_rents: { Args: { p_property_id: string; p_rents: Json }; Returns: undefined };
      set_wa_warden: { Args: { p_property_id: string; p_user_id: string }; Returns: undefined };
      settle_move_out: {
        Args: {
          p_deductions: Json;
          p_refund_method: string;
          p_refund_ref?: string;
          p_tenancy_id: string;
        };
        Returns: string;
      };
      setup_layout: { Args: { p_floors: Json; p_property_id: string }; Returns: Json };
      split_place: { Args: { p_place: string }; Returns: Record<string, unknown> };
      staff_raise_complaint: {
        Args: {
          p_category: Database['public']['Enums']['complaint_category'];
          p_note: string;
          p_tenancy_id: string;
        };
        Returns: string;
      };
      staff_rent_owed: {
        Args: { p_property_id: string };
        Returns: {
          bed: string;
          due: number;
          name: string;
          oldest_due: string;
          room: string;
          tenancy_id: string;
        }[];
      };
      staff_welcome: { Args: Record<PropertyKey, never>; Returns: Json };
      standard_rent_for_bed: { Args: { p_bed_id: string }; Returns: number };
      start_wa_link: { Args: { p_property_id: string }; Returns: Json };
      stay_token: { Args: { p_by: string; p_tenancy_id: string }; Returns: string };
      submit_enquiry: {
        Args: {
          p_beds_per_room: number;
          p_full_name: string;
          p_move_in_month: string;
          p_opt_in: boolean;
          p_phone: string;
          p_token: string;
          p_visit_time: Database['public']['Enums']['visit_time'];
        };
        Returns: undefined;
      };
      submit_residents_claim: {
        Args: {
          p_accepted: boolean;
          p_bed_id: string;
          p_doc_type: Database['public']['Enums']['id_doc_type'];
          p_family_name: string;
          p_family_phone: string;
          p_family_relation: string;
          p_full_name: string;
          p_home_town: string;
          p_notice_version: string;
          p_phone: string;
          p_token: string;
          p_whatsapp?: boolean;
          p_work: string;
        };
        Returns: Json;
      };
      tenancy_for_owner: {
        Args: { p_tenancy_id: string };
        Returns: {
          bill_from: string | null;
          created_at: string;
          created_by: string;
          id: string;
          join_date: string;
          move_out_date: string | null;
          notice_given_on: string | null;
          notice_request_on: string | null;
          notice_requested_at: string | null;
          org_id: string;
          property_id: string;
          status: Database['public']['Enums']['tenancy_status'];
          tenant_id: string;
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'tenancies';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      tenancy_for_token: {
        Args: { p_token: string };
        Returns: {
          bill_from: string | null;
          created_at: string;
          created_by: string;
          id: string;
          join_date: string;
          move_out_date: string | null;
          notice_given_on: string | null;
          notice_request_on: string | null;
          notice_requested_at: string | null;
          org_id: string;
          property_id: string;
          status: Database['public']['Enums']['tenancy_status'];
          tenant_id: string;
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'tenancies';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      tenant_bill: {
        Args: { p_invoice_id: string; p_token: string };
        Returns: {
          created_at: string;
          created_by: string;
          due_date: string;
          id: string;
          kind: Database['public']['Enums']['invoice_kind'];
          org_id: string;
          period_from: string | null;
          period_to: string | null;
          property_id: string;
          tenancy_id: string;
        };
        SetofOptions: {
          from: '*';
          to: 'invoices';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      tenant_cash_wrong: { Args: { p_invoice_id: string; p_token: string }; Returns: string };
      tenant_complaints: { Args: { p_token: string }; Returns: Json };
      tenant_details: { Args: { p_tenancy_id: string }; Returns: Json };
      tenant_give_notice: { Args: { p_leaving_on: string; p_token: string }; Returns: undefined };
      tenant_link_token: { Args: { p_tenancy_id: string }; Returns: string };
      tenant_move_out: { Args: { p_token: string }; Returns: Json };
      tenant_paid_cash: { Args: { p_invoice_id: string; p_token: string }; Returns: string };
      tenant_proof_slot: { Args: { p_invoice_id: string; p_token: string }; Returns: Json };
      tenant_raise_complaint: {
        Args: {
          p_category: Database['public']['Enums']['complaint_category'];
          p_note: string;
          p_token: string;
        };
        Returns: string;
      };
      tenant_receipt_numbers: {
        Args: { p_token: string };
        Returns: {
          amount: number;
          cancelled: boolean;
          number: number;
          paid_on: string;
          payment_id: string;
        }[];
      };
      tenant_reopen_complaint: {
        Args: { p_complaint_id: string; p_note: string; p_token: string };
        Returns: undefined;
      };
      tenant_send_proof: { Args: { p_proof_ids: string[]; p_token: string }; Returns: string };
      tenant_set_whatsapp: {
        Args: { p_notice_version: string; p_on: boolean; p_token: string };
        Returns: undefined;
      };
      tenant_submit_payment: {
        Args: { p_amount: number; p_paid_on: string; p_token: string; p_upi_ref: string };
        Returns: string;
      };
      tenant_view: { Args: { p_token: string }; Returns: Json };
      tenant_whatsapp: { Args: { p_token: string }; Returns: Json };
      tenant_withdraw_notice: { Args: { p_token: string }; Returns: undefined };
      today_ist: { Args: Record<PropertyKey, never>; Returns: string };
      unflag_rent: { Args: { p_request_id: string; p_version: number }; Returns: string };
      unlink_wa: { Args: { p_property_id: string }; Returns: undefined };
      update_complaint: {
        Args: {
          p_complaint_id: string;
          p_note?: string;
          p_status: Database['public']['Enums']['complaint_status'];
        };
        Returns: undefined;
      };
      uuid_v7: { Args: Record<PropertyKey, never>; Returns: string };
      wa_about: { Args: { p_about: string; p_template: string }; Returns: string };
      wa_act_as: { Args: { p_user_id: string }; Returns: string };
      wa_act_done: { Args: { p_before: string }; Returns: undefined };
      wa_alert_backoff: { Args: { p_attempts: number }; Returns: string };
      wa_alert_failed: {
        Args: { p_error: string; p_id: string; p_stuck: boolean; p_unclear: boolean };
        Returns: string;
      };
      wa_alert_for: { Args: { p_about: string; p_template: string }; Returns: number };
      wa_alert_result: {
        Args: {
          p_attempt: number;
          p_error: string;
          p_id: string;
          p_key: string;
          p_result: string;
          p_wa_message_id: string;
        };
        Returns: string;
      };
      wa_answer: {
        Args: {
          p_item: string;
          p_key: string;
          p_message_id: string;
          p_room: string;
          p_tenancy_id: string;
        };
        Returns: Json;
      };
      wa_answer_for: {
        Args: {
          p_item: string;
          p_property_id: string;
          p_role: Database['public']['Enums']['membership_role'];
          p_room?: string;
          p_tenancy_id?: string;
          p_user_id: string;
        };
        Returns: Json;
      };
      wa_approval: {
        Args: { p_id: string; p_key: string; p_message_id: string; p_what: string };
        Returns: Json;
      };
      wa_approvals: {
        Args: { p_key: string; p_message_id: string; p_page: number };
        Returns: Json;
      };
      wa_ask_action: {
        Args: { p_action: string; p_details: Json; p_key: string; p_message_id: string };
        Returns: Json;
      };
      wa_backoff: { Args: { p_attempts: number }; Returns: string };
      wa_bill_templates: { Args: { p_kind: string }; Returns: string[] };
      wa_check_figures: { Args: { p_seconds?: number }; Returns: string };
      wa_claim_alerts: {
        Args: { p_email?: boolean; p_key: string; p_limit: number };
        Returns: Json;
      };
      wa_claim_alerts_if: { Args: { p_limit: number; p_open: boolean }; Returns: Json };
      wa_claim_emails: { Args: { p_key: string; p_limit: number }; Returns: Json };
      wa_claim_emails_if: { Args: { p_limit: number; p_open: boolean }; Returns: Json };
      wa_claim_inbound: { Args: { p_key: string; p_limit: number }; Returns: Json };
      wa_claim_warnings: { Args: { p_key: string }; Returns: Json };
      wa_code_hash: { Args: { p_code: string }; Returns: string };
      wa_decide: {
        Args: {
          p_decision: string;
          p_id: string;
          p_key: string;
          p_message_id: string;
          p_reason: string;
          p_what: string;
        };
        Returns: Json;
      };
      wa_email_of: { Args: { p_message_id: string }; Returns: string };
      wa_email_result: {
        Args: { p_error: string; p_id: string; p_key: string };
        Returns: undefined;
      };
      wa_event: { Args: { p_about: string; p_template: string }; Returns: string };
      wa_failures: {
        Args: Record<PropertyKey, never>;
        Returns: {
          at: string;
          can_retry: boolean;
          email: string;
          error: string;
          id: string;
          property_id: string;
          to_role: string;
          tries: number;
          type: string;
        }[];
      };
      wa_figure_differences: { Args: { p_owner: string; p_property_id: string }; Returns: Json };
      wa_figures_now: { Args: Record<PropertyKey, never>; Returns: Json };
      wa_find_missing_alerts: { Args: { p_seconds?: number }; Returns: number };
      wa_fix_complaint: {
        Args: { p_complaint_id: string; p_key: string; p_message_id: string };
        Returns: Json;
      };
      wa_inbound: {
        Args: {
          p_body: string;
          p_key: string;
          p_kind: string;
          p_message_id: string;
          p_wa_id: string;
        };
        Returns: Json;
      };
      wa_inbound_done: {
        Args: {
          p_attempt: number;
          p_error: string;
          p_id: string;
          p_key: string;
          p_matched_as?: string;
          p_ok: boolean;
          p_retry: boolean;
        };
        Returns: string;
      };
      wa_item: {
        Args: { p_id: string; p_property_id: string; p_user_id: string; p_what: string };
        Returns: Json;
      };
      wa_key_ok: { Args: { p_key: string }; Returns: boolean };
      wa_link_status: { Args: { p_property_id: string }; Returns: Json };
      wa_new_code: { Args: { p_message_id: string }; Returns: string };
      wa_next_morning: { Args: Record<PropertyKey, never>; Returns: string };
      wa_on: { Args: { p_part: string; p_property_id: string }; Returns: boolean };
      wa_open_complaints: {
        Args: { p_key: string; p_message_id: string; p_room: string };
        Returns: Json;
      };
      wa_open_hours: { Args: { p_at: string }; Returns: boolean };
      wa_open_view: { Args: { p_code: string }; Returns: Json };
      wa_own_figures: { Args: { p_owner: string; p_property_id: string }; Returns: Json };
      wa_params: { Args: { p_about: string; p_template: string }; Returns: Json };
      wa_people: { Args: { p_key: string; p_message_id: string }; Returns: Json };
      wa_pgs: { Args: { p_key: string; p_message_id: string }; Returns: Json };
      wa_purge_old_text: { Args: Record<PropertyKey, never>; Returns: number };
      wa_queue_alert: {
        Args: {
          p_about: string;
          p_actor: string;
          p_event: string;
          p_only: string;
          p_org_id: string;
          p_property_id: string;
          p_raised: string;
          p_role: Database['public']['Enums']['membership_role'];
          p_template: string;
        };
        Returns: number;
      };
      wa_queue_resident: {
        Args: {
          p_about: string;
          p_event: string;
          p_raised: string;
          p_template: string;
          p_tenancy_id: string;
        };
        Returns: number;
      };
      wa_receive: { Args: { p_key: string; p_messages: Json }; Returns: number };
      wa_rent_day: { Args: { p_tenancy_id: string }; Returns: number };
      wa_reply_result: {
        Args: { p_id: string; p_key: string; p_sent: boolean; p_wa_message_id: string };
        Returns: undefined;
      };
      wa_reserve_reply: {
        Args: { p_body: string; p_key: string; p_message_id: string };
        Returns: Json;
      };
      wa_resident_choice: {
        Args: { p_at: string; p_notice_version: string; p_on: boolean; p_tenant_id: string };
        Returns: undefined;
      };
      wa_resident_code: { Args: { p_key: string; p_message_id: string }; Returns: string };
      wa_resident_name: { Args: { p_tenancy_id: string }; Returns: string };
      wa_resident_tap: { Args: { p_key: string; p_message_id: string }; Returns: string };
      wa_room_of: { Args: { p_tenancy_id: string }; Returns: string };
      wa_run_action: {
        Args: { p_action_id: string; p_confirm: boolean; p_key: string; p_message_id: string };
        Returns: Json;
      };
      wa_seat_state: {
        Args: { p_property_id: string; p_role: Database['public']['Enums']['membership_role'] };
        Returns: string;
      };
      wa_seats: {
        Args: { p_user_id: string };
        Returns: {
          enabled: boolean;
          is_current: boolean;
          org_id: string;
          pg_name: string;
          property_id: string;
          role: Database['public']['Enums']['membership_role'];
        }[];
      };
      wa_sender: {
        Args: { p_message_id: string };
        Returns: {
          org_id: string;
          pg_name: string;
          property_id: string;
          role: Database['public']['Enums']['membership_role'];
          sent_at: string;
          user_id: string;
        }[];
      };
      wa_set_alerts: { Args: { p_key: string; p_on: boolean; p_wa_id: string }; Returns: boolean };
      wa_set_phone: { Args: { p_on: boolean; p_wa_id: string }; Returns: undefined };
      wa_status: {
        Args: {
          p_error: string;
          p_key: string;
          p_ref: string;
          p_retry: boolean;
          p_status: string;
          p_wa_message_id: string;
        };
        Returns: boolean;
      };
      wa_take_owner_seats: { Args: { p_user_id: string }; Returns: undefined };
      wa_tick: { Args: Record<PropertyKey, never>; Returns: string };
      wa_tick_if: { Args: { p_open: boolean }; Returns: string };
      wa_tidy_alerts: { Args: { p_emails: boolean }; Returns: string[] };
      wa_waiting: { Args: { p_key: string; p_message_id: string }; Returns: boolean };
      wa_warning_sent: { Args: { p_id: string; p_key: string }; Returns: undefined };
      wa_warnings_due: {
        Args: Record<PropertyKey, never>;
        Returns: {
          amount: number;
          created_at: string;
          id: string;
          kind: string;
          pg_ids: string[];
          sent_at: string | null;
          try_at: string;
        }[];
        SetofOptions: {
          from: '*';
          to: 'wa_warnings';
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      wa_watch: { Args: Record<PropertyKey, never>; Returns: number };
      wa_web_figures: { Args: { p_owner: string; p_property_id: string }; Returns: Json };
      warden_bill: {
        Args: { p_invoice_id: string };
        Returns: {
          created_at: string;
          created_by: string;
          due_date: string;
          id: string;
          kind: Database['public']['Enums']['invoice_kind'];
          org_id: string;
          period_from: string | null;
          period_to: string | null;
          property_id: string;
          tenancy_id: string;
        };
        SetofOptions: {
          from: '*';
          to: 'invoices';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      warden_desk: { Args: { p_property_id: string }; Returns: Json };
      warden_record_cash: {
        Args: { p_amount: number; p_invoice_id: string; p_on?: string; p_was?: number };
        Returns: string;
      };
      warden_reply: {
        Args: { p_cash?: number; p_closed: boolean; p_note: string; p_request_id: string };
        Returns: string;
      };
      write_audit: {
        Args: {
          p_action: string;
          p_details?: Json;
          p_entity: string;
          p_entity_id: string;
          p_org_id: string;
        };
        Returns: undefined;
      };
    };
    Enums: {
      assignment_status: 'reserved' | 'active' | 'cancelled';
      billing_mode: 'calendar' | 'anniversary';
      claim_status: 'waiting' | 'confirmed' | 'rejected';
      complaint_category:
        'electrical' | 'plumbing' | 'cleaning' | 'furniture' | 'wifi' | 'food' | 'other';
      complaint_status: 'open' | 'in_progress' | 'fixed';
      deposit_kind: 'received' | 'deduction' | 'refund' | 'forfeit';
      enquiry_status: 'new' | 'visit_fixed' | 'visited' | 'link_sent' | 'moved_in' | 'closed';
      id_doc_status:
        'awaiting_file' | 'uploaded' | 'accepted' | 'rejected' | 'replaced' | 'deleted';
      id_doc_type: 'aadhaar' | 'pan' | 'driving_licence' | 'passport' | 'voter_id' | 'other';
      invite_status: 'pending' | 'accepted' | 'revoked';
      invoice_kind: 'rent' | 'one_off' | 'opening' | 'deposit';
      invoice_line_kind:
        'rent' | 'addon' | 'one_off' | 'late_fee' | 'opening' | 'credit' | 'deposit';
      late_fee_kind: 'none' | 'flat' | 'per_day';
      membership_role: 'owner' | 'warden';
      membership_status: 'active' | 'revoked';
      payment_method: 'upi' | 'cash' | 'deposit';
      payment_status: 'pending' | 'confirmed' | 'rejected';
      pg_type: 'boys' | 'girls' | 'coliving' | 'hostel';
      rate_status: 'waiting' | 'approved' | 'flagged';
      tenancy_status: 'pending' | 'active' | 'cancelled';
      visit_time: 'morning' | 'afternoon' | 'evening';
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, 'public'>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    ? (DefaultSchema['Tables'] & DefaultSchema['Views'])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema['Enums'] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums']
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums'][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema['Enums']
    ? DefaultSchema['Enums'][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema['CompositeTypes'] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes']
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes'][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema['CompositeTypes']
    ? DefaultSchema['CompositeTypes'][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      assignment_status: ['reserved', 'active', 'cancelled'],
      billing_mode: ['calendar', 'anniversary'],
      claim_status: ['waiting', 'confirmed', 'rejected'],
      complaint_category: [
        'electrical',
        'plumbing',
        'cleaning',
        'furniture',
        'wifi',
        'food',
        'other',
      ],
      complaint_status: ['open', 'in_progress', 'fixed'],
      deposit_kind: ['received', 'deduction', 'refund', 'forfeit'],
      enquiry_status: ['new', 'visit_fixed', 'visited', 'link_sent', 'moved_in', 'closed'],
      id_doc_status: ['awaiting_file', 'uploaded', 'accepted', 'rejected', 'replaced', 'deleted'],
      id_doc_type: ['aadhaar', 'pan', 'driving_licence', 'passport', 'voter_id', 'other'],
      invite_status: ['pending', 'accepted', 'revoked'],
      invoice_kind: ['rent', 'one_off', 'opening', 'deposit'],
      invoice_line_kind: ['rent', 'addon', 'one_off', 'late_fee', 'opening', 'credit', 'deposit'],
      late_fee_kind: ['none', 'flat', 'per_day'],
      membership_role: ['owner', 'warden'],
      membership_status: ['active', 'revoked'],
      payment_method: ['upi', 'cash', 'deposit'],
      payment_status: ['pending', 'confirmed', 'rejected'],
      pg_type: ['boys', 'girls', 'coliving', 'hostel'],
      rate_status: ['waiting', 'approved', 'flagged'],
      tenancy_status: ['pending', 'active', 'cancelled'],
      visit_time: ['morning', 'afternoon', 'evening'],
    },
  },
} as const;
