export default function TicketFields({ disabled, guest }: { disabled: boolean; guest: boolean }) {
  const control = 'mt-1.5 block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-normal text-gray-900 focus:border-blue-500 focus:outline-2 focus:outline-blue-500';
  return <fieldset disabled={disabled} className="grid min-w-0 gap-4 text-sm font-medium">
    <div className="grid min-w-0 gap-4 sm:grid-cols-2">
      <label>Customer Name
        <input name="customerName" autoComplete={guest ? 'off' : 'name'} required maxLength={200} className={control} />
      </label>
      <label>Customer Email
        <input name="customerEmail" autoComplete={guest ? 'off' : 'email'} type="email" required maxLength={254} className={control} />
      </label>
    </div>
    <label>Subject
      <input name="subject" autoComplete="off" required maxLength={200} className={control} />
    </label>
    <label>Description
      <textarea name="description" required rows={3} maxLength={10000} className={control + ' resize-y'} />
    </label>
  </fieldset>;
}
