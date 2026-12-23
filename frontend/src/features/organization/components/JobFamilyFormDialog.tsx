import { translateUi, useUiLanguage } from '@/lib/i18n';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useCreateJobFamily, useUpdateJobFamily } from '@/hooks/use-job-families';
import type { JobFamilyListItem } from '@/services/job-family.service';
import { toast } from 'sonner';
import { apiErrorMessage } from '@/lib/utils';

const formSchema = z.object({
  code: z.string().min(1, 'Vui lòng nhập mã'),
  name: z.string().min(1, 'Vui lòng nhập tên'),
  description: z.string().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
});

type FormData = z.infer<typeof formSchema>;

interface JobFamilyFormDialogProps {
  open: boolean;
  onClose: () => void;
  family?: JobFamilyListItem | null;
}

export function JobFamilyFormDialog({ open, onClose, family }: JobFamilyFormDialogProps) {
  useUiLanguage();
  const isEditing = !!family;
  const createMutation = useCreateJobFamily();
  const updateMutation = useUpdateJobFamily();

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      code: '',
      name: '',
      description: '',
      status: 'ACTIVE',
    },
  });

  useEffect(() => {
    if (open) {
      if (family) {
        reset({
          code: family.code,
          name: family.name,
          description: family.description || '',
          status: family.status === 'ARCHIVED' ? 'ACTIVE' : (family.status as any),
        });
      } else {
        reset({
          code: '',
          name: '',
          description: '',
          status: 'ACTIVE',
        });
      }
    }
  }, [open, family, reset]);

  if (!open) return null;

  const onSubmit = async (data: FormData) => {
    try {
      if (isEditing && family) {
        await updateMutation.mutateAsync({
          id: family.id,
          data: {
            name: data.name,
            description: data.description,
            status: data.status as 'ACTIVE' | 'INACTIVE',
          },
        });
        toast.success('Đã cập nhật nhóm công việc');
      } else {
        await createMutation.mutateAsync({
          code: data.code,
          name: data.name,
          description: data.description,
        });
        toast.success('Đã tạo nhóm công việc');
      }
      onClose();
    } catch (error) {
      toast.error(apiErrorMessage(error, isEditing ? 'Không cập nhật được nhóm công việc' : 'Không tạo được nhóm công việc'));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative bg-white rounded-xl shadow-xl max-w-md w-full mx-4 p-6" role="dialog" aria-modal="true">
        <h2 className="text-lg font-semibold text-slate-900 mb-4">
          {isEditing ? 'Sửa nhóm công việc' : 'Tạo nhóm công việc'}
        </h2>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">{translateUi("Mã *")}</label>
            <input
              {...register('code')}
              disabled={isEditing || isSubmitting}
              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 disabled:bg-slate-100"
              placeholder={translateUi("Ví dụ: ENG")}
            />
            {errors.code && <p className="mt-1 text-sm text-red-500">{translateUi(errors.code.message)}</p>}
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">{translateUi("Tên *")}</label>
            <input
              {...register('name')}
              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
              placeholder={translateUi("Ví dụ: Kỹ thuật")}
              disabled={isSubmitting}
            />
            {errors.name && <p className="mt-1 text-sm text-red-500">{translateUi(errors.name.message)}</p>}
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">{translateUi("Mô tả")}</label>
            <textarea
              {...register('description')}
              rows={3}
              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
              disabled={isSubmitting}
            />
          </div>

          {isEditing && (
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">{translateUi("Trạng thái")}</label>
              <select
                {...register('status')}
                className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                disabled={isSubmitting}
              >
                <option value="ACTIVE">{translateUi("Đang dùng")}</option>
                <option value="INACTIVE">{translateUi("Ngừng dùng")}</option>
              </select>
            </div>
          )}

          <div className="flex justify-end gap-3 mt-6">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
              disabled={isSubmitting}
            >{translateUi("Hủy")}</button>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-medium text-white bg-primary-600 rounded-md hover:bg-primary-700 disabled:opacity-50"
              disabled={isSubmitting}
            >
              {isSubmitting ? translateUi('Đang lưu…') : translateUi('Lưu')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
