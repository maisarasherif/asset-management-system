import type { CatalogScopeCategory, TemplateConfigurationComponent } from "../../types/ams";
import { ListFilters, ListPagination, type ListFacet } from "../../components/shared/ListFilters";
import { useListControls } from "../../components/shared/useListControls";

export type TemplateCategoryParent = Pick<CatalogScopeCategory, "main_category_id" | "main_category_name">;

export function useTemplateComponentFilters(
  components: TemplateConfigurationComponent[],
  categoryLabels: ReadonlyMap<string, string>,
  categoryParents?: ReadonlyMap<string, TemplateCategoryParent>
) {
  const controls = useListControls("components", categoryParents ? ["main_category_id", "category_id"] : ["category_id"]);
  const { search, limit } = controls.query;
  const filter = search.toLowerCase();
  const mainCategoryId = controls.filters.main_category_id;
  const selectedCategoryId = controls.filters.category_id;
  const rows = components.map((item) => {
    const categoryId = item.scope_category_id || item.category_id;
    const parent = categoryParents?.get(categoryId) ?? categoryParents?.get(item.category_id);
    return { item, categoryId, parent };
  });

  type Option = ListFacet["options"][number];
  const mainCategoryOptions = new Map<string, Option>();
  const categoryOptions = new Map<string, Option>();
  for (const { item, categoryId, parent } of rows) {
    if (parent) {
      mainCategoryOptions.set(parent.main_category_id, { value: parent.main_category_id, label: parent.main_category_name });
    }
    if (categoryId && (!mainCategoryId || parent?.main_category_id === mainCategoryId)) {
      const label = categoryLabels.get(categoryId) ?? categoryLabels.get(item.category_id) ?? "Unmapped category";
      categoryOptions.set(categoryId, { value: categoryId, label });
    }
  }

  // A saved URL can contain a category from outside the selected main category.
  const categoryIdFilter = mainCategoryId && !categoryOptions.has(selectedCategoryId) ? "" : selectedCategoryId;
  const matching = rows.filter(({ item, categoryId, parent }) =>
    (!mainCategoryId || parent?.main_category_id === mainCategoryId) &&
    (!categoryIdFilter || categoryId === categoryIdFilter) &&
    (!filter || [item.display_id, item.name, item.equipment_type, item.description]
      .some((value) => value?.toLowerCase().includes(filter)))
  ).map(({ item }) => item);
  const meta = { page: controls.page, limit, total: matching.length, total_pages: Math.max(1, Math.ceil(matching.length / limit)) };
  const start = (controls.page - 1) * limit;
  const facets: ListFacet[] = [{ key: "category_id", label: "Category", options: [...categoryOptions.values()] }];
  if (categoryParents) {
    facets.unshift({
      key: "main_category_id", label: "Main category", options: [...mainCategoryOptions.values()],
      clear: (value) => value && selectedCategoryId && !rows.some(({ categoryId, parent }) =>
        categoryId === selectedCategoryId && parent?.main_category_id === value
      ) ? ["category_id"] : [],
    });
  }
  return {
    items: matching.slice(start, start + limit), total: matching.length,
    filter: <ListFilters controls={controls} label="Search configured components" facets={facets} />,
    pagination: <ListPagination controls={controls} meta={meta} />,
  };
}
