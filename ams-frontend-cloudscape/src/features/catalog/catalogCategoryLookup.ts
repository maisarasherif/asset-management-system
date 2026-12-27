import { queryOptions, useQueries, type UseQueryResult } from "@tanstack/react-query";
import { listAllCatalogScopeCategories } from "../../lib/api/ams";
import type { CatalogScope, CatalogScopeCategory } from "../../types/ams";

export function catalogScopeCategoriesOptions(scopeId: string) {
  return queryOptions({
    queryKey: ["catalog-scope-categories", scopeId],
    queryFn: () => listAllCatalogScopeCategories(scopeId),
    enabled: Boolean(scopeId),
  });
}

function combineScopeCategories(results: UseQueryResult<CatalogScopeCategory[]>[]) {
  const categoriesByScope = new Map<string, CatalogScopeCategory[]>();
  const categoriesById = new Map<string, CatalogScopeCategory>();
  let count = 0;

  // Scope order determines the fallback for older records with only a category ID.
  const complete = results.every((result) => result.data !== undefined);
  for (const { data } of complete ? results : []) {
    if (!data?.length) continue;
    categoriesByScope.set(data[0].scope_id, data);
    count += data.length;
    for (const category of data) {
      categoriesById.set(category.scope_category_id, category);
      if (!categoriesById.has(category.category_id)) {
        categoriesById.set(category.category_id, category);
      }
    }
  }

  return {
    categoriesByScope,
    categoriesById,
    count,
    isLoading: results.some((result) => result.isLoading),
    isError: results.some((result) => result.isError),
    retry: () => Promise.all(results.filter((result) => result.isError).map((result) => result.refetch())),
  };
}

export function useCatalogCategoryLookup(scopes: CatalogScope[] | undefined, enabled = true) {
  return useQueries({
    queries: enabled ? (scopes ?? []).map(({ scope_id }) => catalogScopeCategoriesOptions(scope_id)) : [],
    combine: combineScopeCategories,
  });
}

export function catalogCategoryLabels(categories: ReadonlyMap<string, CatalogScopeCategory>, separator = " > ") {
  return new Map(Array.from(categories, ([id, category]) => [
    id,
    `${category.main_category_name}${separator}${category.category_name}`,
  ]));
}

export function scopeIdForPlacement(categories: ReadonlyMap<string, CatalogScopeCategory>, placementId?: string | null) {
  const category = placementId ? categories.get(placementId) : undefined;
  return category && category.scope_category_id === placementId ? category.scope_id : "";
}
