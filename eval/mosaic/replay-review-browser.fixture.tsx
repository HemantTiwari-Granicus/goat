/** External mounting adapter: every imported component comes from the selected historical checkout. */
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import Form, { useForm } from '@root/components/Form';
import Dialog from '@root/components/Dialog';
import Button from '@root/components/Button';
import FormFieldAddress from '@root/components/Field/FormFieldAddress/FormFieldAddress';
import FormFieldMapCoordinates from '@root/components/Field/FormFieldMapCoordinates/FormFieldMapCoordinates';
import DataViewTr from '@root/components/DataView/DataViewTr';
import { mockAddresses } from '@root/mock';

const fields = [{ name: 'fieldA', label: 'Field A', type: 'text' }, { name: 'fieldB', label: 'Field B', type: 'text' }];
const sections = [{ id: 'section-a', title: 'Section A', description: 'Description A', fields: [[['fieldA']]] },
  { id: 'section-b', title: 'Section B', description: 'Description B', collapsed: true, fields: [[['fieldB']]] }];
const formFields = [fields[0]];
const formInitial = { data: { fieldA: 'edited value' } };

function SectionExample() {
  const controller = useForm();
  return <Form {...controller} title="Historical sections" fields={fields} sections={sections} />;
}

function FormExample() {
  const controller = useForm(formInitial);
  const [open, setOpen] = useState(false);
  const [route, setRoute] = useState('form-editor');
  return <>
    <Button label="Request departure" muiAttrs={{ id: 'invoker' }} intent="primary" variant="contained" onClick={() => setOpen(true)} />
    <output id="state">{JSON.stringify({ data: controller.data, route })}</output><output id="route">{route}</output>
    <Form {...controller} title="Historical form" fields={formFields} dialogOpen={open}
      handleDialogClose={leave => { if (leave) setRoute('departed'); setOpen(false); }} />
  </>;
}

function DialogExample() {
  const [open, setOpen] = useState(false);
  return <><Button label="Open Dialog" muiAttrs={{ id: 'invoker' }} intent="primary" variant="contained" onClick={() => setOpen(true)} />
    <output id="state">retained data</output><output id="route">dialog-control</output>
    <Dialog dialogTitle="Historical Dialog" open={open} onClose={() => setOpen(false)}>Content</Dialog></>;
}

function AddressExample() {
  const [value, setValue] = useState(mockAddresses);
  return <><output id="state">{JSON.stringify({ data: value, route: 'address-editor' })}</output><output id="route">address-editor</output>
    <FormFieldAddress value={value} onChange={setValue} onBlur={async () => {}}
      fieldDef={{ name: 'address', label: 'Address', type: 'address', inputSettings: {} }} /></>;
}

function CoordinatesExample() {
  const [value, setValue] = useState({ lat: 12, lng: 22 });
  return <><output id="state">{JSON.stringify({ data: value, route: 'coordinates-editor' })}</output><output id="route">coordinates-editor</output>
    <FormFieldMapCoordinates value={value} onChange={setValue} onBlur={async () => {}}
      fieldDef={{ name: 'map', label: 'Map', type: 'mapCoordinates', inputSettings: { googleMapsApiKey: 'offline-replay' } }} /></>;
}

function SelectionExample() {
  const [checked, setChecked] = useState(false);
  const row = { id: 'row-1', title: 'Historical row' };
  return <table><tbody><DataViewTr checked={checked} columns={[{ name: 'title', label: 'Title' }]}
    row={row} originalRowData={row} hasActions={false} onCheckboxClick={() => setChecked(value => !value)} /></tbody></table>;
}

const examples = { sections: SectionExample, form: FormExample, dialog: DialogExample,
  address: AddressExample, coordinates: CoordinatesExample, selection: SelectionExample };
const Component = examples[new URL(location.href).searchParams.get('scenario') ?? 'dialog'];
createRoot(document.getElementById('root')!).render(<Component />);
