
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "audit_logs": {
                  Row: {
                    "action": string,"actor_id": string | null,"after": Json | null,"before": Json | null,"created_at": string,"entity_id": string | null,"entity_type": string,"id": number,"organization_id": string,"reason": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"after"?: Json | null,"before"?: Json | null,"created_at"?: string,"entity_id"?: string | null,"entity_type": string,"id"?: never,"organization_id": string,"reason"?: string | null
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"after"?: Json | null,"before"?: Json | null,"created_at"?: string,"entity_id"?: string | null,"entity_type"?: string,"id"?: never,"organization_id"?: string,"reason"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_logs_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"branch_inventory": {
                  Row: {
                    "branch_id": string,"id": string,"in_transit_out": number,"on_hand": number,"organization_id": string,"quarantined": number,"reserved": number,"updated_at": string,"variant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "branch_id": string,"id"?: string,"in_transit_out"?: number,"on_hand"?: number,"organization_id": string,"quarantined"?: number,"reserved"?: number,"updated_at"?: string,"variant_id": string
                  }
                  Update: {
                    "branch_id"?: string,"id"?: string,"in_transit_out"?: number,"on_hand"?: number,"organization_id"?: string,"quarantined"?: number,"reserved"?: number,"updated_at"?: string,"variant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "branch_inventory_organization_id_branch_id_fkey"
      columns: ["organization_id","branch_id"]
isOneToOne: false
      referencedRelation: "branches"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "branch_inventory_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "branch_inventory_organization_id_variant_id_fkey"
      columns: ["organization_id","variant_id"]
isOneToOne: false
      referencedRelation: "product_variants"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"branch_prices": {
                  Row: {
                    "branch_id": string,"organization_id": string,"price": number,"updated_at": string,"variant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "branch_id": string,"organization_id"?: string,"price": number,"updated_at"?: string,"variant_id": string
                  }
                  Update: {
                    "branch_id"?: string,"organization_id"?: string,"price"?: number,"updated_at"?: string,"variant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "branch_prices_organization_id_branch_id_fkey"
      columns: ["organization_id","branch_id"]
isOneToOne: false
      referencedRelation: "branches"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "branch_prices_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "branch_prices_organization_id_variant_id_fkey"
      columns: ["organization_id","variant_id"]
isOneToOne: false
      referencedRelation: "product_variants"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"branches": {
                  Row: {
                    "code": string,"created_at": string,"id": string,"is_active": boolean,"name": string,"organization_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"id"?: string,"is_active"?: boolean,"name": string,"organization_id": string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"organization_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "branches_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"brands": {
                  Row: {
                    "created_at": string,"id": string,"name": string,"organization_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"name": string,"organization_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"name"?: string,"organization_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "brands_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"device_identifiers": {
                  Row: {
                    "created_at": string,"device_unit_id": string,"id": string,"organization_id": string,"type": Database["public"]['Enums']["identifier_type"],"value": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"device_unit_id": string,"id"?: string,"organization_id": string,"type": Database["public"]['Enums']["identifier_type"],"value": string
                  }
                  Update: {
                    "created_at"?: string,"device_unit_id"?: string,"id"?: string,"organization_id"?: string,"type"?: Database["public"]['Enums']["identifier_type"],"value"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "device_identifiers_organization_id_device_unit_id_fkey"
      columns: ["organization_id","device_unit_id"]
isOneToOne: false
      referencedRelation: "device_units"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"device_tacs": {
                  Row: {
                    "created_at": string,"model_id": string,"organization_id": string,"tac": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"model_id": string,"organization_id"?: string,"tac": string
                  }
                  Update: {
                    "created_at"?: string,"model_id"?: string,"organization_id"?: string,"tac"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "device_tacs_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "device_tacs_organization_id_model_id_fkey"
      columns: ["organization_id","model_id"]
isOneToOne: false
      referencedRelation: "product_models"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"device_unit_costs": {
                  Row: {
                    "acquisition_cost": number,"device_unit_id": string,"organization_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "acquisition_cost": number,"device_unit_id": string,"organization_id": string
                  }
                  Update: {
                    "acquisition_cost"?: number,"device_unit_id"?: string,"organization_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "device_unit_costs_organization_id_device_unit_id_fkey"
      columns: ["organization_id","device_unit_id"]
isOneToOne: false
      referencedRelation: "device_units"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"device_units": {
                  Row: {
                    "branch_id": string,"created_at": string,"id": string,"organization_id": string,"status": Database["public"]['Enums']["device_status"],"updated_at": string,"variant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "branch_id": string,"created_at"?: string,"id"?: string,"organization_id": string,"status"?: Database["public"]['Enums']["device_status"],"updated_at"?: string,"variant_id": string
                  }
                  Update: {
                    "branch_id"?: string,"created_at"?: string,"id"?: string,"organization_id"?: string,"status"?: Database["public"]['Enums']["device_status"],"updated_at"?: string,"variant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "device_units_organization_id_branch_id_fkey"
      columns: ["organization_id","branch_id"]
isOneToOne: false
      referencedRelation: "branches"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "device_units_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "device_units_organization_id_variant_id_fkey"
      columns: ["organization_id","variant_id"]
isOneToOne: false
      referencedRelation: "product_variants"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"external_lookup_usage": {
                  Row: {
                    "count": number,"day": string,"organization_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "count"?: number,"day": string,"organization_id": string
                  }
                  Update: {
                    "count"?: number,"day"?: string,"organization_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "external_lookup_usage_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"import_batches": {
                  Row: {
                    "created_at": string,"created_by": string,"file_name": string,"id": string,"idempotency_key": string,"organization_id": string,"payload_hash": string,"report": NonNullable<Json>,"row_count": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by": string,"file_name": string,"id"?: string,"idempotency_key": string,"organization_id": string,"payload_hash": string,"report": NonNullable<Json>,"row_count": number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string,"file_name"?: string,"id"?: string,"idempotency_key"?: string,"organization_id"?: string,"payload_hash"?: string,"report"?: NonNullable<Json>,"row_count"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "import_batches_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"inventory_costs": {
                  Row: {
                    "avg_unit_cost": number,"branch_inventory_id": string,"organization_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "avg_unit_cost": number,"branch_inventory_id": string,"organization_id": string,"updated_at"?: string
                  }
                  Update: {
                    "avg_unit_cost"?: number,"branch_inventory_id"?: string,"organization_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "inventory_costs_organization_id_branch_inventory_id_fkey"
      columns: ["organization_id","branch_inventory_id"]
isOneToOne: false
      referencedRelation: "branch_inventory"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"inventory_movements": {
                  Row: {
                    "actor_id": string,"branch_id": string,"created_at": string,"device_unit_id": string | null,"id": number,"movement_type": Database["public"]['Enums']["movement_type"],"organization_id": string,"qty_delta": number,"reason": string | null,"ref_id": string,"ref_type": string,"variant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id": string,"branch_id": string,"created_at"?: string,"device_unit_id"?: string | null,"id"?: never,"movement_type": Database["public"]['Enums']["movement_type"],"organization_id": string,"qty_delta": number,"reason"?: string | null,"ref_id": string,"ref_type": string,"variant_id": string
                  }
                  Update: {
                    "actor_id"?: string,"branch_id"?: string,"created_at"?: string,"device_unit_id"?: string | null,"id"?: never,"movement_type"?: Database["public"]['Enums']["movement_type"],"organization_id"?: string,"qty_delta"?: number,"reason"?: string | null,"ref_id"?: string,"ref_type"?: string,"variant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "inventory_movements_organization_id_branch_id_fkey"
      columns: ["organization_id","branch_id"]
isOneToOne: false
      referencedRelation: "branches"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "inventory_movements_organization_id_device_unit_id_fkey"
      columns: ["organization_id","device_unit_id"]
isOneToOne: false
      referencedRelation: "device_units"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "inventory_movements_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inventory_movements_organization_id_variant_id_fkey"
      columns: ["organization_id","variant_id"]
isOneToOne: false
      referencedRelation: "product_variants"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"org_sequences": {
                  Row: {
                    "last_value": number,"name": string,"organization_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "last_value": number,"name": string,"organization_id": string
                  }
                  Update: {
                    "last_value"?: number,"name"?: string,"organization_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "org_sequences_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"organization_subscriptions": {
                  Row: {
                    "organization_id": string,"paid_until": string | null,"plan_code": string,"trial_ends_at": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "organization_id": string,"paid_until"?: string | null,"plan_code": string,"trial_ends_at"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "organization_id"?: string,"paid_until"?: string | null,"plan_code"?: string,"trial_ends_at"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "organization_subscriptions_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: true
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "organization_subscriptions_plan_code_fkey"
      columns: ["plan_code"]
isOneToOne: false
      referencedRelation: "plans"
      referencedColumns: ["code"]
    }
                  ]
                },"organizations": {
                  Row: {
                    "created_at": string,"currency": string,"id": string,"name": string,"timezone": string,"vat_rate": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"currency"?: string,"id"?: string,"name": string,"timezone"?: string,"vat_rate"?: number
                  }
                  Update: {
                    "created_at"?: string,"currency"?: string,"id"?: string,"name"?: string,"timezone"?: string,"vat_rate"?: number
                  }
                  Relationships: [
                    
                  ]
                },"payment_methods": {
                  Row: {
                    "code": string,"fee_pct": number,"id": string,"is_active": boolean,"name": string,"organization_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"fee_pct"?: number,"id"?: string,"is_active"?: boolean,"name": string,"organization_id": string
                  }
                  Update: {
                    "code"?: string,"fee_pct"?: number,"id"?: string,"is_active"?: boolean,"name"?: string,"organization_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "payment_methods_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"payments": {
                  Row: {
                    "amount": number,"created_at": string,"created_by": string,"fee_amount": number,"fee_pct": number,"id": string,"kind": Database["public"]['Enums']["payment_kind"],"method_id": string,"organization_id": string,"reference": string | null,"return_id": string | null,"sale_id": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"created_at"?: string,"created_by": string,"fee_amount"?: number,"fee_pct"?: number,"id"?: string,"kind": Database["public"]['Enums']["payment_kind"],"method_id": string,"organization_id": string,"reference"?: string | null,"return_id"?: string | null,"sale_id": string,"status"?: string
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"created_by"?: string,"fee_amount"?: number,"fee_pct"?: number,"id"?: string,"kind"?: Database["public"]['Enums']["payment_kind"],"method_id"?: string,"organization_id"?: string,"reference"?: string | null,"return_id"?: string | null,"sale_id"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "payments_organization_id_method_id_fkey"
      columns: ["organization_id","method_id"]
isOneToOne: false
      referencedRelation: "payment_methods"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "payments_organization_id_sale_id_fkey"
      columns: ["organization_id","sale_id"]
isOneToOne: false
      referencedRelation: "sales"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "payments_return_fk"
      columns: ["organization_id","return_id"]
isOneToOne: false
      referencedRelation: "sale_returns"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"permissions": {
                  Row: {
                    "description": string,"is_sensitive": boolean,"key": string,"label": string,"module": string
                  }
                  ComputedFields: never
                  Insert: {
                    "description": string,"is_sensitive"?: boolean,"key": string,"label": string,"module": string
                  }
                  Update: {
                    "description"?: string,"is_sensitive"?: boolean,"key"?: string,"label"?: string,"module"?: string
                  }
                  Relationships: [
                    
                  ]
                },"plans": {
                  Row: {
                    "code": string,"max_branches": number | null,"max_staff": number | null,"monthly_price": number,"name": string,"sort": number
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"max_branches"?: number | null,"max_staff"?: number | null,"monthly_price": number,"name": string,"sort": number
                  }
                  Update: {
                    "code"?: string,"max_branches"?: number | null,"max_staff"?: number | null,"monthly_price"?: number,"name"?: string,"sort"?: number
                  }
                  Relationships: [
                    
                  ]
                },"platform_admins": {
                  Row: {
                    "created_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"product_identifiers": {
                  Row: {
                    "created_at": string,"id": string,"model_id": string | null,"organization_id": string,"type": Database["public"]['Enums']["identifier_type"],"value": string,"variant_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"model_id"?: string | null,"organization_id"?: string,"type": Database["public"]['Enums']["identifier_type"],"value": string,"variant_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"model_id"?: string | null,"organization_id"?: string,"type"?: Database["public"]['Enums']["identifier_type"],"value"?: string,"variant_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_identifiers_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_identifiers_organization_id_model_id_fkey"
      columns: ["organization_id","model_id"]
isOneToOne: false
      referencedRelation: "product_models"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "product_identifiers_organization_id_variant_id_fkey"
      columns: ["organization_id","variant_id"]
isOneToOne: false
      referencedRelation: "product_variants"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"product_models": {
                  Row: {
                    "brand_id": string,"created_at": string,"id": string,"is_active": boolean,"name": string,"organization_id": string,"release_year": number | null,"spec_source": string | null,"spec_verified_at": string | null,"specs": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_id": string,"created_at"?: string,"id"?: string,"is_active"?: boolean,"name": string,"organization_id"?: string,"release_year"?: number | null,"spec_source"?: string | null,"spec_verified_at"?: string | null,"specs"?: NonNullable<Json>
                  }
                  Update: {
                    "brand_id"?: string,"created_at"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"organization_id"?: string,"release_year"?: number | null,"spec_source"?: string | null,"spec_verified_at"?: string | null,"specs"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_models_organization_id_brand_id_fkey"
      columns: ["organization_id","brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "product_models_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"product_variants": {
                  Row: {
                    "color": string | null,"condition": string,"created_at": string,"default_price": number,"id": string,"imei_count": number,"is_active": boolean,"model_id": string,"organization_id": string,"ram_gb": number | null,"region": string | null,"sku": string,"spec_overrides": NonNullable<Json>,"storage_gb": number | null,"tracking_method": Database["public"]['Enums']["tracking_method"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "color"?: string | null,"condition"?: string,"created_at"?: string,"default_price": number,"id"?: string,"imei_count"?: number,"is_active"?: boolean,"model_id": string,"organization_id"?: string,"ram_gb"?: number | null,"region"?: string | null,"sku": string,"spec_overrides"?: NonNullable<Json>,"storage_gb"?: number | null,"tracking_method": Database["public"]['Enums']["tracking_method"],"updated_at"?: string
                  }
                  Update: {
                    "color"?: string | null,"condition"?: string,"created_at"?: string,"default_price"?: number,"id"?: string,"imei_count"?: number,"is_active"?: boolean,"model_id"?: string,"organization_id"?: string,"ram_gb"?: number | null,"region"?: string | null,"sku"?: string,"spec_overrides"?: NonNullable<Json>,"storage_gb"?: number | null,"tracking_method"?: Database["public"]['Enums']["tracking_method"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_variants_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_variants_organization_id_model_id_fkey"
      columns: ["organization_id","model_id"]
isOneToOne: false
      referencedRelation: "product_models"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"email": string | null,"full_name": string,"id": string,"is_active": boolean,"organization_id": string,"role_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email"?: string | null,"full_name"?: string,"id": string,"is_active"?: boolean,"organization_id": string,"role_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"email"?: string | null,"full_name"?: string,"id"?: string,"is_active"?: boolean,"organization_id"?: string,"role_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "profiles_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "profiles_organization_id_role_id_fkey"
      columns: ["organization_id","role_id"]
isOneToOne: false
      referencedRelation: "roles"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"purchase_receipt_line_identifiers": {
                  Row: {
                    "id": string,"line_id": string,"organization_id": string,"receipt_id": string,"type": Database["public"]['Enums']["identifier_type"],"value": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"line_id": string,"organization_id": string,"receipt_id": string,"type": Database["public"]['Enums']["identifier_type"],"value": string
                  }
                  Update: {
                    "id"?: string,"line_id"?: string,"organization_id"?: string,"receipt_id"?: string,"type"?: Database["public"]['Enums']["identifier_type"],"value"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "purchase_receipt_line_identifie_organization_id_receipt_id_fkey"
      columns: ["organization_id","receipt_id"]
isOneToOne: false
      referencedRelation: "purchase_receipts"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "purchase_receipt_line_identifiers_organization_id_line_id_fkey"
      columns: ["organization_id","line_id"]
isOneToOne: false
      referencedRelation: "purchase_receipt_lines"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"purchase_receipt_lines": {
                  Row: {
                    "created_at": string,"id": string,"organization_id": string,"quantity": number,"receipt_id": string,"unit_cost": number | null,"variant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"organization_id": string,"quantity": number,"receipt_id": string,"unit_cost"?: number | null,"variant_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"organization_id"?: string,"quantity"?: number,"receipt_id"?: string,"unit_cost"?: number | null,"variant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "purchase_receipt_lines_organization_id_receipt_id_fkey"
      columns: ["organization_id","receipt_id"]
isOneToOne: false
      referencedRelation: "purchase_receipts"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "purchase_receipt_lines_organization_id_variant_id_fkey"
      columns: ["organization_id","variant_id"]
isOneToOne: false
      referencedRelation: "product_variants"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"purchase_receipts": {
                  Row: {
                    "branch_id": string,"committed_at": string | null,"committed_by": string | null,"created_at": string,"created_by": string,"id": string,"idempotency_key": string | null,"organization_id": string,"reference": string | null,"status": Database["public"]['Enums']["receipt_status"],"supplier_name": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "branch_id": string,"committed_at"?: string | null,"committed_by"?: string | null,"created_at"?: string,"created_by": string,"id"?: string,"idempotency_key"?: string | null,"organization_id": string,"reference"?: string | null,"status"?: Database["public"]['Enums']["receipt_status"],"supplier_name"?: string | null
                  }
                  Update: {
                    "branch_id"?: string,"committed_at"?: string | null,"committed_by"?: string | null,"created_at"?: string,"created_by"?: string,"id"?: string,"idempotency_key"?: string | null,"organization_id"?: string,"reference"?: string | null,"status"?: Database["public"]['Enums']["receipt_status"],"supplier_name"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "purchase_receipts_organization_id_branch_id_fkey"
      columns: ["organization_id","branch_id"]
isOneToOne: false
      referencedRelation: "branches"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "purchase_receipts_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"quarantine_releases": {
                  Row: {
                    "actor_id": string,"branch_id": string,"created_at": string,"device_unit_id": string | null,"id": string,"idempotency_key": string,"organization_id": string,"payload_hash": string,"quantity": number,"reason": string,"restocked": boolean,"variant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id": string,"branch_id": string,"created_at"?: string,"device_unit_id"?: string | null,"id"?: string,"idempotency_key": string,"organization_id": string,"payload_hash": string,"quantity": number,"reason": string,"restocked": boolean,"variant_id": string
                  }
                  Update: {
                    "actor_id"?: string,"branch_id"?: string,"created_at"?: string,"device_unit_id"?: string | null,"id"?: string,"idempotency_key"?: string,"organization_id"?: string,"payload_hash"?: string,"quantity"?: number,"reason"?: string,"restocked"?: boolean,"variant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "quarantine_releases_organization_id_branch_id_fkey"
      columns: ["organization_id","branch_id"]
isOneToOne: false
      referencedRelation: "branches"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "quarantine_releases_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quarantine_releases_organization_id_variant_id_fkey"
      columns: ["organization_id","variant_id"]
isOneToOne: false
      referencedRelation: "product_variants"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"role_permissions": {
                  Row: {
                    "organization_id": string,"permission_key": string,"role_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "organization_id": string,"permission_key": string,"role_id": string
                  }
                  Update: {
                    "organization_id"?: string,"permission_key"?: string,"role_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "role_permissions_organization_id_role_id_fkey"
      columns: ["organization_id","role_id"]
isOneToOne: false
      referencedRelation: "roles"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "role_permissions_permission_key_fkey"
      columns: ["permission_key"]
isOneToOne: false
      referencedRelation: "permissions"
      referencedColumns: ["key"]
    }
                  ]
                },"roles": {
                  Row: {
                    "branch_scope": Database["public"]['Enums']["branch_scope"],"created_at": string,"description": string,"id": string,"is_owner_role": boolean,"max_discount_pct": number,"name": string,"organization_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "branch_scope": Database["public"]['Enums']["branch_scope"],"created_at"?: string,"description"?: string,"id"?: string,"is_owner_role"?: boolean,"max_discount_pct"?: number,"name": string,"organization_id": string,"updated_at"?: string
                  }
                  Update: {
                    "branch_scope"?: Database["public"]['Enums']["branch_scope"],"created_at"?: string,"description"?: string,"id"?: string,"is_owner_role"?: boolean,"max_discount_pct"?: number,"name"?: string,"organization_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "roles_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"sale_item_costs": {
                  Row: {
                    "organization_id": string,"sale_item_id": string,"unit_cost": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "organization_id": string,"sale_item_id": string,"unit_cost"?: number | null
                  }
                  Update: {
                    "organization_id"?: string,"sale_item_id"?: string,"unit_cost"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "sale_item_costs_organization_id_sale_item_id_fkey"
      columns: ["organization_id","sale_item_id"]
isOneToOne: false
      referencedRelation: "sale_items"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"sale_items": {
                  Row: {
                    "device_unit_id": string | null,"discount_amount": number,"gross_amount": number,"id": string,"identifiers": (string)[],"net_amount": number,"organization_id": string,"quantity": number,"returned_quantity": number,"sale_id": string,"unit_price": number,"variant_id": string,"vat_amount": number
                  }
                  ComputedFields: never
                  Insert: {
                    "device_unit_id"?: string | null,"discount_amount"?: number,"gross_amount": number,"id"?: string,"identifiers"?: (string)[],"net_amount": number,"organization_id": string,"quantity": number,"returned_quantity"?: number,"sale_id": string,"unit_price": number,"variant_id": string,"vat_amount": number
                  }
                  Update: {
                    "device_unit_id"?: string | null,"discount_amount"?: number,"gross_amount"?: number,"id"?: string,"identifiers"?: (string)[],"net_amount"?: number,"organization_id"?: string,"quantity"?: number,"returned_quantity"?: number,"sale_id"?: string,"unit_price"?: number,"variant_id"?: string,"vat_amount"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "sale_items_organization_id_device_unit_id_fkey"
      columns: ["organization_id","device_unit_id"]
isOneToOne: false
      referencedRelation: "device_units"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "sale_items_organization_id_sale_id_fkey"
      columns: ["organization_id","sale_id"]
isOneToOne: false
      referencedRelation: "sales"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "sale_items_organization_id_variant_id_fkey"
      columns: ["organization_id","variant_id"]
isOneToOne: false
      referencedRelation: "product_variants"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"sale_return_items": {
                  Row: {
                    "gross_amount": number,"net_amount": number,"organization_id": string,"quantity": number,"return_id": string,"sale_item_id": string,"vat_amount": number
                  }
                  ComputedFields: never
                  Insert: {
                    "gross_amount"?: number,"net_amount"?: number,"organization_id": string,"quantity": number,"return_id": string,"sale_item_id": string,"vat_amount"?: number
                  }
                  Update: {
                    "gross_amount"?: number,"net_amount"?: number,"organization_id"?: string,"quantity"?: number,"return_id"?: string,"sale_item_id"?: string,"vat_amount"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "sale_return_items_organization_id_return_id_fkey"
      columns: ["organization_id","return_id"]
isOneToOne: false
      referencedRelation: "sale_returns"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "sale_return_items_organization_id_sale_item_id_fkey"
      columns: ["organization_id","sale_item_id"]
isOneToOne: false
      referencedRelation: "sale_items"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"sale_returns": {
                  Row: {
                    "branch_id": string,"created_at": string,"created_by": string,"id": string,"idempotency_key": string,"organization_id": string,"payload_hash": string,"reason": string,"refund_total": number,"sale_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "branch_id": string,"created_at"?: string,"created_by": string,"id"?: string,"idempotency_key": string,"organization_id": string,"payload_hash": string,"reason": string,"refund_total"?: number,"sale_id": string
                  }
                  Update: {
                    "branch_id"?: string,"created_at"?: string,"created_by"?: string,"id"?: string,"idempotency_key"?: string,"organization_id"?: string,"payload_hash"?: string,"reason"?: string,"refund_total"?: number,"sale_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sale_returns_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sale_returns_organization_id_sale_id_fkey"
      columns: ["organization_id","sale_id"]
isOneToOne: false
      referencedRelation: "sales"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"sales": {
                  Row: {
                    "branch_id": string,"cashier_id": string,"created_at": string,"customer_name": string | null,"discount_total": number,"gross_total": number,"id": string,"idempotency_key": string,"net_total": number,"number": number,"organization_id": string,"payload_hash": string,"status": Database["public"]['Enums']["sale_status"],"subtotal": number,"vat_rate": number,"vat_total": number,"void_idempotency_key": string | null,"void_reason": string | null,"voided_at": string | null,"voided_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "branch_id": string,"cashier_id": string,"created_at"?: string,"customer_name"?: string | null,"discount_total"?: number,"gross_total"?: number,"id"?: string,"idempotency_key": string,"net_total"?: number,"number": number,"organization_id": string,"payload_hash": string,"status"?: Database["public"]['Enums']["sale_status"],"subtotal"?: number,"vat_rate": number,"vat_total"?: number,"void_idempotency_key"?: string | null,"void_reason"?: string | null,"voided_at"?: string | null,"voided_by"?: string | null
                  }
                  Update: {
                    "branch_id"?: string,"cashier_id"?: string,"created_at"?: string,"customer_name"?: string | null,"discount_total"?: number,"gross_total"?: number,"id"?: string,"idempotency_key"?: string,"net_total"?: number,"number"?: number,"organization_id"?: string,"payload_hash"?: string,"status"?: Database["public"]['Enums']["sale_status"],"subtotal"?: number,"vat_rate"?: number,"vat_total"?: number,"void_idempotency_key"?: string | null,"void_reason"?: string | null,"voided_at"?: string | null,"voided_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "sales_organization_id_branch_id_fkey"
      columns: ["organization_id","branch_id"]
isOneToOne: false
      referencedRelation: "branches"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "sales_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"staff_branches": {
                  Row: {
                    "branch_id": string,"created_at": string,"organization_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "branch_id": string,"created_at"?: string,"organization_id": string,"user_id": string
                  }
                  Update: {
                    "branch_id"?: string,"created_at"?: string,"organization_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_branches_organization_id_branch_id_fkey"
      columns: ["organization_id","branch_id"]
isOneToOne: false
      referencedRelation: "branches"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "staff_branches_organization_id_user_id_fkey"
      columns: ["organization_id","user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"stock_adjustments": {
                  Row: {
                    "actor_id": string,"branch_id": string,"created_at": string,"id": string,"idempotency_key": string,"organization_id": string,"payload_hash": string,"qty_delta": number,"reason": string,"variant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id": string,"branch_id": string,"created_at"?: string,"id"?: string,"idempotency_key": string,"organization_id": string,"payload_hash": string,"qty_delta": number,"reason": string,"variant_id": string
                  }
                  Update: {
                    "actor_id"?: string,"branch_id"?: string,"created_at"?: string,"id"?: string,"idempotency_key"?: string,"organization_id"?: string,"payload_hash"?: string,"qty_delta"?: number,"reason"?: string,"variant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_adjustments_organization_id_branch_id_fkey"
      columns: ["organization_id","branch_id"]
isOneToOne: false
      referencedRelation: "branches"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "stock_adjustments_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_adjustments_organization_id_variant_id_fkey"
      columns: ["organization_id","variant_id"]
isOneToOne: false
      referencedRelation: "product_variants"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"stock_transfer_devices": {
                  Row: {
                    "device_unit_id": string,"item_id": string,"organization_id": string,"received": boolean,"transfer_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "device_unit_id": string,"item_id": string,"organization_id": string,"received"?: boolean,"transfer_id": string
                  }
                  Update: {
                    "device_unit_id"?: string,"item_id"?: string,"organization_id"?: string,"received"?: boolean,"transfer_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_transfer_devices_organization_id_device_unit_id_fkey"
      columns: ["organization_id","device_unit_id"]
isOneToOne: false
      referencedRelation: "device_units"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "stock_transfer_devices_organization_id_item_id_fkey"
      columns: ["organization_id","item_id"]
isOneToOne: false
      referencedRelation: "stock_transfer_items"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"stock_transfer_items": {
                  Row: {
                    "id": string,"organization_id": string,"quantity_dispatched": number,"quantity_received": number,"quantity_requested": number,"transfer_id": string,"unit_cost": number | null,"variant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"organization_id": string,"quantity_dispatched"?: number,"quantity_received"?: number,"quantity_requested": number,"transfer_id": string,"unit_cost"?: number | null,"variant_id": string
                  }
                  Update: {
                    "id"?: string,"organization_id"?: string,"quantity_dispatched"?: number,"quantity_received"?: number,"quantity_requested"?: number,"transfer_id"?: string,"unit_cost"?: number | null,"variant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_transfer_items_organization_id_transfer_id_fkey"
      columns: ["organization_id","transfer_id"]
isOneToOne: false
      referencedRelation: "stock_transfers"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "stock_transfer_items_organization_id_variant_id_fkey"
      columns: ["organization_id","variant_id"]
isOneToOne: false
      referencedRelation: "product_variants"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"stock_transfers": {
                  Row: {
                    "approved_at": string | null,"approved_by": string | null,"cancel_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"close_reason": string | null,"closed_at": string | null,"closed_by": string | null,"dispatch_key": string | null,"dispatched_at": string | null,"dispatched_by": string | null,"from_branch_id": string,"id": string,"idempotency_key": string,"note": string | null,"number": number,"organization_id": string,"payload_hash": string,"requested_at": string,"requested_by": string,"returned_to_source": boolean | null,"status": Database["public"]['Enums']["transfer_status"],"to_branch_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "approved_at"?: string | null,"approved_by"?: string | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"close_reason"?: string | null,"closed_at"?: string | null,"closed_by"?: string | null,"dispatch_key"?: string | null,"dispatched_at"?: string | null,"dispatched_by"?: string | null,"from_branch_id": string,"id"?: string,"idempotency_key": string,"note"?: string | null,"number": number,"organization_id": string,"payload_hash": string,"requested_at"?: string,"requested_by": string,"returned_to_source"?: boolean | null,"status"?: Database["public"]['Enums']["transfer_status"],"to_branch_id": string
                  }
                  Update: {
                    "approved_at"?: string | null,"approved_by"?: string | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"close_reason"?: string | null,"closed_at"?: string | null,"closed_by"?: string | null,"dispatch_key"?: string | null,"dispatched_at"?: string | null,"dispatched_by"?: string | null,"from_branch_id"?: string,"id"?: string,"idempotency_key"?: string,"note"?: string | null,"number"?: number,"organization_id"?: string,"payload_hash"?: string,"requested_at"?: string,"requested_by"?: string,"returned_to_source"?: boolean | null,"status"?: Database["public"]['Enums']["transfer_status"],"to_branch_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_transfers_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_transfers_organization_id_from_branch_id_fkey"
      columns: ["organization_id","from_branch_id"]
isOneToOne: false
      referencedRelation: "branches"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "stock_transfers_organization_id_to_branch_id_fkey"
      columns: ["organization_id","to_branch_id"]
isOneToOne: false
      referencedRelation: "branches"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"tac_models": {
                  Row: {
                    "brand": string,"model": string,"tac": string
                  }
                  ComputedFields: never
                  Insert: {
                    "brand": string,"model": string,"tac": string
                  }
                  Update: {
                    "brand"?: string,"model"?: string,"tac"?: string
                  }
                  Relationships: [
                    
                  ]
                },"transfer_receipts": {
                  Row: {
                    "created_at": string,"id": string,"idempotency_key": string,"organization_id": string,"payload_hash": string,"received_by": string,"transfer_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"idempotency_key": string,"organization_id": string,"payload_hash": string,"received_by": string,"transfer_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"idempotency_key"?: string,"organization_id"?: string,"payload_hash"?: string,"received_by"?: string,"transfer_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "transfer_receipts_organization_id_transfer_id_fkey"
      columns: ["organization_id","transfer_id"]
isOneToOne: false
      referencedRelation: "stock_transfers"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "add_receipt_identifier":
{ Args: { "p_identifier": string,"p_line_id": string }; Returns: undefined
                           },
"add_receipt_item":
{ Args: { "p_identifiers": (string)[],"p_receipt_id": string,"p_unit_cost": number,"p_variant_id": string }; Returns: string
                           },
"adjust_stock":
{ Args: { "p_branch_id": string,"p_idempotency_key": string,"p_qty_delta": number,"p_reason": string,"p_variant_id": string }; Returns: string
                           },
"am_platform_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"approve_transfer":
{ Args: { "p_id": string }; Returns: string
                           },
"assign_staff":
{ Args: { "p_branch_ids": (string)[],"p_is_active": boolean,"p_role_id": string,"p_user_id": string }; Returns: undefined
                           },
"assistant_candidates":
{ Args: { "p_branch_id": string,"p_brand_ids": (string)[],"p_max_price": number,"p_min_ram_gb": number,"p_min_storage_gb": number,"p_require_5g": boolean,"p_require_nfc": boolean }; Returns: {
              "available": number,"brand": string,"color": string,"model": string,"price": number,"ram_gb": number,"sku": string,"spec_source": string,"spec_verified_at": string,"specs": Json,"storage_gb": number,"variant_id": string
            }[]
                           },
"cancel_receipt":
{ Args: { "p_receipt_id": string }; Returns: undefined
                           },
"cancel_transfer":
{ Args: { "p_id": string,"p_reason": string }; Returns: string
                           },
"close_transfer":
{ Args: { "p_devices": (string)[],"p_id": string,"p_items": Json,"p_reason": string }; Returns: string
                           },
"commit_receipt":
{ Args: { "p_idempotency_key": string,"p_receipt_id": string }; Returns: string
                           },
"company_branches":
{ Args: Record<PropertyKey, never>; Returns: {
              "code": string,"id": string,"name": string
            }[]
                           },
"complete_sale":
{ Args: { "p_branch_id": string,"p_customer_name": string,"p_idempotency_key": string,"p_items": Json,"p_payments": Json }; Returns: string
                           },
"create_branch":
{ Args: { "p_code": string,"p_name": string }; Returns: string
                           },
"create_receipt":
{ Args: { "p_branch_id": string,"p_reference": string,"p_supplier_name": string }; Returns: string
                           },
"delete_role":
{ Args: { "p_role_id": string }; Returns: undefined
                           },
"dispatch_transfer":
{ Args: { "p_devices": (string)[],"p_id": string,"p_idempotency_key": string }; Returns: string
                           },
"import_opening_stock":
{ Args: { "p_commit": boolean,"p_file_name": string,"p_idempotency_key": string,"p_rows": Json }; Returns: Json
                           },
"lookup_identifier":
{ Args: { "p_value": string }; Returns: Json
                           },
"lookup_tac_model":
{ Args: { "p_tac": string }; Returns: {
              "brand": string,"model": string
            }[]
                           },
"map_identifier":
{ Args: { "p_kind": string,"p_model_id": string,"p_value": string,"p_variant_id": string }; Returns: undefined
                           },
"my_access":
{ Args: Record<PropertyKey, never>; Returns: {
              "branch_ids": (string)[],"permissions": (string)[],"scope": Database["public"]['Enums']["branch_scope"]
            }[]
                           },
"my_subscription":
{ Args: Record<PropertyKey, never>; Returns: {
              "branches_used": number,"is_owner": boolean,"max_branches": number,"max_staff": number,"monthly_price": number,"organization_name": string,"paid_until": string,"plan_code": string,"plan_name": string,"staff_used": number,"status": string,"trial_ends_at": string
            }[]
                           },
"platform_companies":
{ Args: Record<PropertyKey, never>; Returns: {
              "branches_used": number,"created_at": string,"id": string,"name": string,"owner_email": string,"paid_until": string,"plan_code": string,"staff_used": number,"status": string,"trial_ends_at": string
            }[]
                           },
"platform_set_subscription":
{ Args: { "p_org": string,"p_paid_until": string,"p_plan": string,"p_trial_ends_at": string }; Returns: undefined
                           },
"process_return":
{ Args: { "p_idempotency_key": string,"p_items": Json,"p_reason": string,"p_refunds": Json,"p_sale_id": string }; Returns: string
                           },
"receipt_line_costs":
{ Args: { "p_receipt_id": string }; Returns: {
              "line_id": string,"unit_cost": number
            }[]
                           },
"receive_transfer":
{ Args: { "p_devices": (string)[],"p_id": string,"p_idempotency_key": string,"p_items": Json }; Returns: string
                           },
"register_company":
{ Args: { "p_branch_code": string,"p_branch_name": string,"p_company": string,"p_full_name": string,"p_user_id": string }; Returns: string
                           },
"release_quarantine":
{ Args: { "p_branch_id": string,"p_device_unit_id": string,"p_idempotency_key": string,"p_quantity": number,"p_reason": string,"p_restock": boolean,"p_variant_id": string }; Returns: string
                           },
"remove_receipt_line":
{ Args: { "p_line_id": string }; Returns: undefined
                           },
"report_payments":
{ Args: { "p_branch_ids": (string)[],"p_from": string,"p_to": string }; Returns: {
              "branch_id": string,"business_date": string,"fees": number,"method_code": string,"method_name": string,"received": number,"refunded": number
            }[]
                           },
"report_products":
{ Args: { "p_branch_ids": (string)[],"p_from": string,"p_to": string }; Returns: {
              "brand": string,"model": string,"net_sales": number,"sku": string,"units": number,"variant_id": string
            }[]
                           },
"report_sales_daily":
{ Args: { "p_branch_ids": (string)[],"p_from": string,"p_to": string }; Returns: Database["public"]['CompositeTypes']["report_sales_daily_row"][]
                          SetofOptions: {
        from: "*"
        to: "report_sales_daily_row"
        isOneToOne: false
        isSetofReturn: true
      } },
"report_staff":
{ Args: { "p_branch_ids": (string)[],"p_from": string,"p_to": string }; Returns: {
              "branch_id": string,"cashier_id": string,"discounts": number,"full_name": string,"net_sales": number,"sales_count": number,"units": number
            }[]
                           },
"report_stock":
{ Args: { "p_branch_ids": (string)[] }; Returns: {
              "aging_since": string,"available": number,"branch_id": string,"brand": string,"in_transit_out": number,"last_sold_at": string,"model": string,"on_hand": number,"quarantined": number,"reserved": number,"sku": string,"stock_value": number,"tracking_method": string,"variant_id": string
            }[]
                           },
"report_stock_integrity":
{ Args: { "p_branch_ids": (string)[] }; Returns: {
              "branch_id": string,"ledger_sum": number,"on_hand": number,"variant_id": string
            }[]
                           },
"request_transfer":
{ Args: { "p_from": string,"p_idempotency_key": string,"p_items": Json,"p_note": string,"p_to": string }; Returns: string
                           },
"save_company_settings":
{ Args: { "p_name": string,"p_vat_rate": number }; Returns: undefined
                           },
"save_payment_method":
{ Args: { "p_code": string,"p_fee_pct": number,"p_id": string,"p_is_active": boolean,"p_name": string }; Returns: string
                           },
"save_role":
{ Args: { "p_branch_scope": Database["public"]['Enums']["branch_scope"],"p_description": string,"p_max_discount_pct": number,"p_name": string,"p_permissions": (string)[],"p_role_id": string }; Returns: string
                           },
"set_receipt_line":
{ Args: { "p_line_id": string,"p_quantity": number,"p_unit_cost": number }; Returns: undefined
                           },
"take_external_lookup":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"void_sale":
{ Args: { "p_idempotency_key": string,"p_reason": string,"p_sale_id": string }; Returns: string
                           }
          }
          Enums: {
            "branch_scope": "SINGLE"|"MULTIPLE"|"ALL","device_status": "IN_STOCK"|"RESERVED"|"IN_TRANSIT"|"SOLD"|"QUARANTINE"|"DAMAGED"|"WRITTEN_OFF","identifier_type": "IMEI"|"SERIAL"|"GTIN"|"MODEL_NUMBER"|"INTERNAL","movement_type": "OPENING"|"RECEIPT"|"SALE"|"RETURN"|"VOID"|"TRANSFER_OUT"|"TRANSFER_IN"|"ADJUSTMENT","payment_kind": "SALE"|"REFUND","receipt_status": "DRAFT"|"COMMITTED"|"CANCELLED","sale_status": "COMPLETED"|"VOIDED","tracking_method": "SERIALIZED"|"QUANTITY","transfer_status": "REQUESTED"|"APPROVED"|"DISPATCHED"|"PARTIALLY_RECEIVED"|"RECEIVED"|"CANCELLED"|"CLOSED"
          }
          CompositeTypes: {
            "report_sales_daily_row": {
                        "business_date": string | null,"branch_id": string | null,"sales_count": number | null,"units": number | null,"sales_gross": number | null,"discounts": number | null,"net_sales": number | null,"vat": number | null,"returns_count": number | null,"returned_units": number | null,"returns_gross": number | null,"returns_net": number | null,"returns_vat": number | null,"cogs": number | null,"returns_cogs": number | null,"payment_fees": number | null,"lines_without_cost": number | null
                      }
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "branch_scope": ["SINGLE", "MULTIPLE", "ALL"],"device_status": ["IN_STOCK", "RESERVED", "IN_TRANSIT", "SOLD", "QUARANTINE", "DAMAGED", "WRITTEN_OFF"],"identifier_type": ["IMEI", "SERIAL", "GTIN", "MODEL_NUMBER", "INTERNAL"],"movement_type": ["OPENING", "RECEIPT", "SALE", "RETURN", "VOID", "TRANSFER_OUT", "TRANSFER_IN", "ADJUSTMENT"],"payment_kind": ["SALE", "REFUND"],"receipt_status": ["DRAFT", "COMMITTED", "CANCELLED"],"sale_status": ["COMPLETED", "VOIDED"],"tracking_method": ["SERIALIZED", "QUANTITY"],"transfer_status": ["REQUESTED", "APPROVED", "DISPATCHED", "PARTIALLY_RECEIVED", "RECEIVED", "CANCELLED", "CLOSED"]
          }
        }
} as const
